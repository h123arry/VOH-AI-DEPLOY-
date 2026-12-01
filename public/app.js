const $ = (selector) => document.querySelector(selector);
const conversation = $("#conversation");
const messages = $("#messages");
const welcome = $("#welcome");
const input = $("#userInput");
const sendButton = $("#sendButton");
const stopButton = $("#stopButton");
const typingIndicator = $("#typingIndicator");
const dialog = $("#settingsDialog");
const sessionKey = "voh_session_id";
const historyKey = "voh_history";
const settingKey = "voh_settings";
const newId = () => crypto.randomUUID();
let sessionId = localStorage.getItem(sessionKey) || newId();
localStorage.setItem(sessionKey, sessionId);
let history = safeParse(localStorage.getItem(historyKey), []);
let settings = { voice: true, save: true, ...safeParse(localStorage.getItem(settingKey), {}) };
let busy = false;
let currentAbortController;
let recognition;

function safeParse(value, fallback) { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } }
function persist() { if (settings.save) localStorage.setItem(historyKey, JSON.stringify(history.slice(-100))); else localStorage.removeItem(historyKey); }
function scrollToEnd() { conversation.scrollTop = conversation.scrollHeight; }
function appendMessage(role, text, save = true) {
  const item = { role, text, id: newId() };
  history.push(item);
  renderMessage(item);
  if (save) persist();
  welcome.hidden = true;
  requestAnimationFrame(scrollToEnd);
  return item;
}
function safeMarkdown(text) {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const blocks = [];
  let html = escaped.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
    const i = blocks.push(`<pre><code>${code.trimEnd()}</code></pre>`) - 1;
    return `@@CODE${i}@@`;
  });
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>");
  html = html.split("\n").map((line) => /^\s*[-*]\s+/.test(line) ? `<span class="md-list">• ${line.replace(/^\s*[-*]\s+/, "")}</span>` : line).join("<br>");
  return html.replace(/@@CODE(\d+)@@/g, (_m, i) => blocks[Number(i)]);
}
function renderMessage(item) {
  const article = document.createElement("article");
  article.className = `message ${item.role === "user" ? "from-user" : "from-ai"}`;
  article.dataset.id = item.id;
  const label = document.createElement("div"); label.className = "message-label"; label.textContent = item.role === "user" ? "YOU" : "VOH AI";
  const body = document.createElement("div"); body.className = "message-body";
  if (item.role === "assistant") body.innerHTML = safeMarkdown(item.text); else body.textContent = item.text;
  article.append(label, body);
  if (item.role === "assistant") {
    const copy = document.createElement("button"); copy.className = "copy-button"; copy.type = "button"; copy.textContent = "Copy";
    copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(item.text); copy.textContent = "Copied"; setTimeout(() => copy.textContent = "Copy", 1100); } catch { copy.textContent = "Unavailable"; } });
    article.append(copy);
  }
  messages.append(article);
}
function renderHistory() { messages.replaceChildren(); history.forEach(renderMessage); welcome.hidden = history.length > 0; if (history.length) scrollToEnd(); }
function setBusy(value) { busy = value; sendButton.disabled = value; sendButton.hidden = value; stopButton.hidden = !value; input.disabled = value; typingIndicator.hidden = !value; }
async function send(text = input.value) {
  const message = text.trim();
  if (!message || busy) return;
  input.value = ""; resizeInput(); appendMessage("user", message); setBusy(true);
  let streamedText = "";
  let liveArticle;
  currentAbortController = new AbortController();
  try {
    const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json", "Accept": "text/event-stream" }, body: JSON.stringify({ message, sessionId }), signal: currentAbortController.signal });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || "Something went wrong. Please try again.");
    }
    if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
      const data = await response.json();
      appendMessage("assistant", data.reply);
      streamedText = data.reply;
    } else {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;
      const showToken = (token) => {
        streamedText += token;
        if (!liveArticle) {
          liveArticle = document.createElement("article");
          liveArticle.className = "message from-ai";
          const label = document.createElement("div"); label.className = "message-label"; label.textContent = "VOH AI";
          const body = document.createElement("div"); body.className = "message-body"; body.dataset.streaming = "true";
          liveArticle.append(label, body); messages.append(liveArticle); welcome.hidden = true;
        }
        liveArticle.querySelector(".message-body").textContent = streamedText;
        scrollToEnd();
      };
      const handleEvent = (line) => {
        if (!line.startsWith("data: ")) return;
        const event = JSON.parse(line.slice(6));
        if (event.type === "delta") showToken(event.text);
        if (event.type === "error") throw new Error(event.error);
        if (event.type === "done") completed = true;
      };
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const lines = buffer.split("\n"); buffer = lines.pop() || "";
        for (const line of lines) handleEvent(line.trimEnd());
        if (done) break;
      }
      if (buffer.trim()) handleEvent(buffer.trimEnd());
      if (!completed) throw new Error("The stream ended before the reply finished. Please try again.");
      if (liveArticle) liveArticle.remove();
      appendMessage("assistant", streamedText);
    }
    if (streamedText && settings.voice && "speechSynthesis" in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(streamedText)); }
  } catch (error) {
    if (liveArticle) liveArticle.remove();
    if (error.name !== "AbortError") appendMessage("assistant", error.message || "I couldn’t connect just now. Your message is still visible above—please try again.");
  } finally { currentAbortController = undefined; setBusy(false); input.focus(); }
}
function resizeInput() { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 180)}px`; }
async function clearChat() {
  if (busy) return;
  try { await fetch(`/api/chat/${encodeURIComponent(sessionId)}`, { method: "DELETE" }); } catch {}
  history = []; sessionId = newId(); localStorage.setItem(sessionKey, sessionId); localStorage.removeItem(historyKey);
  messages.replaceChildren(); welcome.hidden = false; dialog.close(); input.focus();
}
function startVoice() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) { alert("Voice input isn’t supported in this browser. You can still type your message."); return; }
  recognition = new SpeechRecognition(); recognition.lang = navigator.language || "en-US"; recognition.continuous = false;
  recognition.onresult = (event) => { input.value = event.results[0][0].transcript; resizeInput(); send(); };
  recognition.onerror = () => { $("#voiceButton").classList.remove("recording"); };
  recognition.onend = () => $("#voiceButton").classList.remove("recording");
  $("#voiceButton").classList.add("recording"); recognition.start();
}

sendButton.addEventListener("click", () => send());
stopButton.addEventListener("click", () => { currentAbortController?.abort(); window.speechSynthesis?.cancel?.(); });
input.addEventListener("input", resizeInput);
input.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); } });
$("#voiceButton").addEventListener("click", startVoice);
$("#settingsButton").addEventListener("click", () => dialog.showModal());
$("#clearButton").addEventListener("click", clearChat);
$("#voiceToggle").checked = settings.voice;
$("#memoryToggle").checked = settings.save;
$("#voiceToggle").addEventListener("change", (event) => { settings.voice = event.target.checked; localStorage.setItem(settingKey, JSON.stringify(settings)); });
$("#memoryToggle").addEventListener("change", (event) => {
  settings.save = event.target.checked; localStorage.setItem(settingKey, JSON.stringify(settings));
  if (settings.save) persist(); else localStorage.removeItem(historyKey);
});
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
document.querySelectorAll("[data-prompt]").forEach((button) => button.addEventListener("click", () => send(button.dataset.prompt)));
renderHistory(); input.focus();
fetch("/api/health").then((response) => response.json()).then((status) => {
  const indicator = $("#serviceStatus");
  if (!indicator) return;
  indicator.innerHTML = status.aiConfigured
    ? '<span class="status-dot"></span> Ready to think with you'
    : '<span class="status-dot status-dot-off"></span> AI service needs setup';
  indicator.title = status.aiConfigured ? "AI connection is ready" : "The server owner needs to configure the AI provider key.";
}).catch(() => {
  const indicator = $("#serviceStatus");
  if (indicator) indicator.innerHTML = '<span class="status-dot status-dot-off"></span> Connection unavailable';
});
