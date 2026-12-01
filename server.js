import express from "express";
import OpenAI from "openai";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = Number(process.env.PORT) || 3000;
const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "public");
const MAX_MESSAGE_CHARS = 12_000;
const MAX_SESSIONS = 500;
const SESSION_TTL_MS = 60 * 60 * 1000;
const HISTORY_LIMIT = 20;
const MAX_CONTEXT_CHARS = 36_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 20;
const sessions = new Map();
const requestCounts = new Map();

const client = process.env.OPENROUTER_API_KEY
  ? new OpenAI({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
      defaultHeaders: {
        "HTTP-Referer": process.env.APP_URL || "https://voh-ai.app",
        "X-Title": "VOH AI",
      },
    })
  : null;

const systemPrompt = `You are VOH AI, a capable, warm, and clear general-purpose assistant created by VOICEOFHARRISON. Help with a wide range of everyday questions, explanations, brainstorming, writing, learning, and programming. For coding requests, give complete, runnable examples when useful, explain assumptions, and help debug errors. Match the user's level of detail and tone; do not force short answers when the question needs depth. Ask a focused clarifying question when it would materially improve the answer. Be honest about uncertainty and current-information limits, and do not claim to have performed actions you have not performed. Avoid unnecessary refusals; when a request crosses a safety boundary, briefly say what you cannot help with and offer a useful safe alternative. Do not claim to be unrestricted or infallible.`;

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.static(publicDir, { extensions: ["html"] }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(client) });
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.use((req, res, next) => {
  if (req.method !== "POST" || req.path !== "/api/chat") return next();
  const now = Date.now();
  for (const [ip, entry] of requestCounts) {
    if (now - entry.startedAt > RATE_WINDOW_MS) requestCounts.delete(ip);
  }
  const suppliedSession = req.body?.sessionId;
  const key = typeof suppliedSession === "string" && /^[\w-]{8,100}$/.test(suppliedSession)
    ? `session:${suppliedSession}`
    : `ip:${req.ip || req.socket.remoteAddress || "unknown"}`;
  const entry = requestCounts.get(key);
  if (entry && now - entry.startedAt < RATE_WINDOW_MS && entry.count >= RATE_LIMIT) {
    return res.status(429).json({ error: "You’ve sent a lot of messages in a short time. Please wait a minute and try again." });
  }
  if (!entry || now - entry.startedAt >= RATE_WINDOW_MS) requestCounts.set(key, { startedAt: now, count: 1 });
  else entry.count += 1;
  return next();
});

app.post("/api/chat", async (req, res) => {
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "";

  if (!message) return res.status(400).json({ error: "Write a message to get started." });
  if (message.length > MAX_MESSAGE_CHARS) {
    return res.status(413).json({ error: "That message is too long. Please shorten it and try again." });
  }
  if (!/^[\w-]{8,100}$/.test(sessionId)) {
    return res.status(400).json({ error: "This chat session is invalid. Start a new chat and try again." });
  }
  if (!client) {
    return res.status(503).json({ error: "The AI service is not configured yet. Please try again later." });
  }

  try {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (now - session.updatedAt > SESSION_TTL_MS) sessions.delete(id);
    }
    if (!sessions.has(sessionId) && sessions.size >= MAX_SESSIONS) {
      const oldestId = sessions.keys().next().value;
      if (oldestId) sessions.delete(oldestId);
    }

    const previous = sessions.get(sessionId)?.messages ?? [];
    const context = [];
    let contextChars = message.length;
    for (let index = previous.length - 1; index >= 0; index -= 1) {
      const turn = previous[index];
      if (contextChars + turn.content.length > MAX_CONTEXT_CHARS) break;
      context.unshift(turn);
      contextChars += turn.content.length;
    }
    const messages = [
      { role: "system", content: systemPrompt },
      ...context,
      { role: "user", content: message },
    ];
    const controller = new AbortController();
    let finished = false;
    let clientClosed = false;
    const closeUpstream = () => {
      if (!finished && !res.writableEnded) {
        clientClosed = true;
        controller.abort();
      }
    };
    res.on("close", closeUpstream);

    const stream = await client.chat.completions.create({
      model: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
      messages,
      max_tokens: 1800,
      temperature: 0.7,
      stream: true,
    }, { signal: controller.signal });

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    let reply = "";
    const sendEvent = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
    try {
      for await (const chunk of stream) {
        const token = chunk.choices?.[0]?.delta?.content;
        if (typeof token !== "string" || !token) continue;
        reply += token;
        sendEvent({ type: "delta", text: token });
      }
      if (clientClosed) return;
      if (!reply.trim()) {
        sendEvent({ type: "error", error: "VOH AI didn’t return a reply. Please try again." });
        finished = true;
        return res.end();
      }

      sessions.set(sessionId, {
        messages: [...previous, { role: "user", content: message }, { role: "assistant", content: reply }].slice(-HISTORY_LIMIT),
        updatedAt: now,
      });
      sendEvent({ type: "done", sessionId });
      finished = true;
      return res.end();
    } catch (error) {
      if (clientClosed || controller.signal.aborted) return;
      console.error("VOH AI stream failed:", error?.status || error?.message || "Unknown error");
      if (!res.headersSent) {
        const status = error?.status === 429 ? 429 : 502;
        return res.status(status).json({ error: status === 429 ? "VOH AI is busy right now. Please try again in a moment." : "I couldn’t reach VOH AI just now. Your message is still here—please try again." });
      }
      sendEvent({ type: "error", error: error?.status === 429 ? "VOH AI is busy right now. Please try again in a moment." : "The connection ended before VOH AI finished. Please try again." });
      finished = true;
      return res.end();
    } finally {
      finished = true;
      res.off("close", closeUpstream);
    }
  } catch (error) {
    console.error("VOH AI request failed:", error?.status || error?.message || "Unknown error");
    if (res.headersSent) {
      res.end(`data: ${JSON.stringify({ type: "error", error: "I couldn’t reach VOH AI just now. Please try again." })}\n\n`);
      return;
    }
    const status = error?.status === 429 ? 429 : 502;
    return res.status(status).json({ error: status === 429 ? "VOH AI is busy right now. Please try again in a moment." : "I couldn’t reach VOH AI just now. Your message is still here—please try again." });
  }
});

app.delete("/api/chat/:sessionId", (req, res) => {
  const { sessionId } = req.params;
  sessions.delete(sessionId);
  return res.json({ ok: true });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`VOH AI listening on port ${port}`);
  if (!client) console.warn("OPENROUTER_API_KEY is not set; chat requests will return 503.");
});
