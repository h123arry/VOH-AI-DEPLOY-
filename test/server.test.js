import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import net from "node:net";
import http from "node:http";

let child;
let baseUrl;
let provider;
let providerUrl;
const receivedRequests = [];
let cancelledProviderStreams = 0;

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

before(async () => {
  provider = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => raw += chunk);
    req.on("end", () => {
      const body = JSON.parse(raw);
      receivedRequests.push(body);
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      const part = (content, finish = null) => `data: ${JSON.stringify({ id: "mock", object: "chat.completion.chunk", created: 1, model: "mock-model", choices: [{ index: 0, delta: content === null ? {} : { content }, finish_reason: finish }] })}\n\n`;
      const lastUserMessage = body.messages.filter((item) => item.role === "user").at(-1)?.content;
      if (lastUserMessage === "cancel me") {
        res.write(part("partial "));
        const timer = setTimeout(() => { res.write(part("late token")); res.end("data: [DONE]\n\n"); }, 3000);
        res.on("close", () => { clearTimeout(timer); if (!res.writableEnded) cancelledProviderStreams += 1; });
        return;
      }
      res.write(part("A streamed "));
      setTimeout(() => res.write(part("VOH reply.")), 10);
      setTimeout(() => { res.write(part(null, "stop")); res.end("data: [DONE]\n\n"); }, 20);
    });
  });
  const providerPort = await freePort();
  await new Promise((resolve) => provider.listen(providerPort, "127.0.0.1", resolve));
  providerUrl = `http://127.0.0.1:${providerPort}/v1`;

  const appPort = await freePort();
  baseUrl = `http://127.0.0.1:${appPort}`;
  child = spawn(process.execPath, ["server.js"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(appPort), OPENROUTER_API_KEY: "test-key", OPENROUTER_BASE_URL: providerUrl },
    stdio: "ignore",
  });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Test server exited with ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, "test server should start within 6 seconds");
});

after(async () => {
  if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  if (provider?.listening) await new Promise((resolve) => provider.close(resolve));
});

test("serves the chat experience and health status", async () => {
  const page = await fetch(`${baseUrl}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /What’s on your/);
  const health = await fetch(`${baseUrl}/api/health`);
  assert.deepEqual(await health.json(), { ok: true, aiConfigured: true });
});

test("streams an AI reply and carries prior turns into the same session", async () => {
  const send = (message) => fetch(`${baseUrl}/api/chat`, {
    method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ message, sessionId: "stream-session-01" }),
  });
  const first = await send("hello");
  assert.equal(first.status, 200);
  assert.match(first.headers.get("content-type"), /text\/event-stream/);
  const streamText = await first.text();
  assert.match(streamText, /A streamed /);
  assert.match(streamText, /VOH reply\./);
  assert.match(streamText, /"type":"done"/);

  const second = await send("and again");
  assert.equal(second.status, 200);
  await second.text();
  const sessionCalls = receivedRequests.filter((request) => request.messages?.some((item) => item.content === "hello"));
  assert.ok(sessionCalls.length >= 2);
  const followUp = receivedRequests.find((request) => request.messages?.some((item) => item.content === "and again"));
  assert.ok(followUp.messages.some((item) => item.role === "assistant" && item.content === "A streamed VOH reply."));
});

test("cancelling a browser stream aborts the upstream generation", async () => {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ message: "cancel me", sessionId: "cancel-session-01" }),
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  await reader.read();
  controller.abort();
  await reader.cancel().catch(() => {});
  for (let attempt = 0; attempt < 30 && cancelledProviderStreams === 0; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.ok(cancelledProviderStreams > 0, "upstream mock should observe the disconnected stream");
});

test("validates payloads and rejects oversized messages", async () => {
  const invalid = await fetch(`${baseUrl}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "hello", sessionId: "bad" }) });
  assert.equal(invalid.status, 400);
  const tooLong = await fetch(`${baseUrl}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "x".repeat(12_001), sessionId: "12345678" }) });
  assert.equal(tooLong.status, 413);
});

test("clears a session and throttles bursts of chat requests", async () => {
  const clear = await fetch(`${baseUrl}/api/chat/12345678`, { method: "DELETE" });
  assert.equal(clear.status, 200);
  assert.deepEqual(await clear.json(), { ok: true });
  let finalStatus;
  for (let i = 0; i < 25; i += 1) {
    const response = await fetch(`${baseUrl}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "hello", sessionId: "burst-session-001" }) });
    finalStatus = response.status;
    if (finalStatus === 429) break;
    await response.text();
  }
  assert.equal(finalStatus, 429);
});
