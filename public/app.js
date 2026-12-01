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
const conversationsKey = "voh_conversations";
const activeKey = "voh_active_conversation";
const settingKey = "voh_settings";
const newId = () => crypto.randomUUID();
const safeParse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
let settings = { voice: true, save: true, ...safeParse(localStorage.getItem(settingKey), {}) };
let conversations = safeParse(localStorage.getItem(conversationsKey), null);
if (!Array.isArray(conversations)) {
  const oldHistory = safeParse(localStorage.getItem(historyKey), []);
  conversations = oldHistory.length ? [{ id: newId(), sessionId: localStorage.getItem(sessionKey) || newId(), title: String(oldHistory.find((m) => m.role === "user")?.text || "New chat").slice(0, 54), updatedAt: Date.now(), messages: oldHistory }] : [];
}
let activeId = localStorage.getItem(activeKey);
if (!conversations.some((item) => item.id === activeId)) activeId = conversations[0]?.id || null;
if (!activeId) {
  const initial = { id: newId(), sessionId: newId(), title: "New chat", updatedAt: Date.now(), messages: [] };
  conversations.unshift(initial); activeId = initial.id;
}
let active = conversations.find((item) => item.id === activeId);
let sessionId = active.sessionId || newId();
let history = Array.isArray(active.messages) ? active.messages : [];
let busy = false;
let currentAbortController;
let recognition;

function persist() {
  active.messages = history.slice(-100);
  active.sessionId = sessionId;
  active.updatedAt = Date.now();
  const firstUserMessage = history.find((item) => item.role === "user")?.text;
  if (firstUserMessage && active.title === "New chat") active.title = firstUserMessage.replace(/\s+/g, " ").slice(0, 54);
  conversations = conversations.slice(0, 40);
  if (settings.save) {
    localStorage.setItem(conversationsKey, JSON.stringify(conversations));
    localStorage.setItem(activeKey, activeId);
    localStorage.removeItem(historyKey);
  } else {
    localStorage.removeItem(conversationsKey);
    localStorage.removeItem(activeKey);
    localStorage.removeItem(historyKey);
  }
  renderConversationList();
}
function scrollToEnd() { conversation.scrollTop = conversation.scrollHeight; }
function appendMessage(role, text) {
  const item = { role, text, id: newId() };
  history.push(item); renderMessage(item); persist(); welcome.hidden = true;
  requestAnimationFrame(scrollToEnd);
  return item;
}
function safeMarkdown(text) {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const blocks = [];
  let html = escaped.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_m, _lang, code) => {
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
function renderHistory() {
  messages.replaceChildren(); history.forEach(renderMessage); welcome.hidden = history.length > 0;
  if (history.length) scrollToEnd();
}
function renderConversationList() {
  const list = $("#conversationList");
  if (!list) return;
  const query = $("#historySearch").value.trim().toLowerCase();
  list.replaceChildren();
  const visible = conversations.filter((item) => !query || item.title.toLowerCase().includes(query) || item.messages.some((msg) => msg.text.toLowerCase().includes(query)));
  if (!visible.length) {
    const empty = document.createElement("p"); empty.className = "history-empty";
    empty.textContent = query ? "No chats match that search." : "Your conversations will appear here.";
    list.append(empty); return;
  }
  visible.forEach((item) => {
    const row = document.createElement("div"); row.className = `history-item${item.id === activeId ? " active" : ""}`;
    const select = document.createElement("button"); select.className = "history-select"; select.type = "button"; select.textContent = item.title || "New chat"; select.title = item.title || "New chat";
    select.addEventListener("click", () => switchConversation(item.id));
    const rename = document.createElement("button"); rename.className = "history-action"; rename.type = "button"; rename.textContent = "✎"; rename.title = "Rename chat"; rename.setAttribute("aria-label", `Rename ${item.title}`);
    rename.addEventListener("click", () => renameConversation(item.id));
    const remove = document.createElement("button"); remove.className = "history-action delete"; remove.type = "button"; remove.textContent = "×"; remove.title = "Delete chat"; remove.setAttribute("aria-label", `Delete ${item.title}`);
    remove.addEventListener("click", () => deleteConversation(item.id));
    row.append(select, rename, remove); list.append(row);
  });
}
function setBusy(value) { busy = value; sendButton.disabled = value; sendButton.hidden = value; stopButton.hidden = !value; input.disabled = value; typingIndicator.hidden = !value; }
function switchConversation(id) {
  if (busy || id === activeId) return;
  activeId = id; active = conversations.find((item) => item.id === id);
  if (!active) return;
  sessionId = active.sessionId || newId(); history = Array.isArray(active.messages) ? active.messages : [];
  if (settings.save) localStorage.setItem(activeKey, activeId);
  renderHistory(); renderConversationList(); $("#historyPanel").classList.remove("open"); input.focus();
}
function createConversation() {
  if (busy) return;
  active = { id: newId(), sessionId: newId(), title: "New chat", updatedAt: Date.now(), messages: [] };
  conversations.unshift(active); activeId = active.id; sessionId = active.sessionId; history = [];
  persist(); renderHistory(); $("#historyPanel").classList.remove("open"); input.focus();
}
function renameConversation(id) {
  const item = conversations.find((entry) => entry.id === id);
  if (!item) return;
  const next = window.prompt("Rename this conversation", item.title || "New chat");
  if (next?.trim()) { item.title = next.trim().slice(0, 54); persist(); }
}
async function deleteConversation(id) {
  if (busy) return;
  const item = conversations.find((entry) => entry.id === id);
  if (!item || !window.confirm(`Delete “${item.title || "New chat"}” from this device?`)) return;
  fetch(`/api/chat/${encodeURIComponent(item.sessionId)}`, { method: "DELETE" }).catch(() => {});
  conversations = conversations.filter((entry) => entry.id !== id);
  if (id === activeId) {
    if (conversations.length) { activeId = conversations[0].id; active = conversations[0]; sessionId = active.sessionId; history = active.messages || []; }
    else { active = { id: newId(), sessionId: newId(), title: "New chat", updatedAt: Date.now(), messages: [] }; conversations = [active]; activeId = active.id; sessionId = active.sessionId; history = []; }
    renderHistory();
  }
  persist();
}
async function clearConversation() {
  if (busy) return;
  fetch(`/api/chat/${encodeURIComponent(sessionId)}`, { method: "DELETE" }).catch(() => {});
  history = []; sessionId = newId(); active.sessionId = sessionId; active.title = "New chat"; active.updatedAt = Date.now(); active.messages = [];
  persist(); renderHistory(); dialog.close(); input.focus();
}
function exportConversations() {
  const payload = { app: "VOH AI", exportedAt: new Date().toISOString(), conversations: conversations.map(({ title, updatedAt, messages: items }) => ({ title, updatedAt: new Date(updatedAt).toISOString(), messages: items.map(({ role, text }) => ({ role, text })) })) };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `voh-ai-chats-${new Date().toISOString().slice(0, 10)}.json`; anchor.click(); URL.revokeObjectURL(url);
}
async function send(text = input.value) {
  const message = text.trim();
  if (!message || busy) return;
  input.value = ""; resizeInput(); appendMessage("user", message); setBusy(true);
  let streamedText = ""; let liveArticle; currentAbortController = new AbortController();
  try {
    const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json", "Accept": "text/event-stream" }, body: JSON.stringify({ message, sessionId }), signal: currentAbortController.signal });
    if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || "Something went wrong. Please try again."); }
    if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
      const data = await response.json(); appendMessage("assistant", data.reply); streamedText = data.reply;
    } else {
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ""; let completed = false;
      const showToken = (token) => {
        streamedText += token;
        if (!liveArticle) { liveArticle = document.createElement("article"); liveArticle.className = "message from-ai"; const label = document.createElement("div"); label.className = "message-label"; label.textContent = "VOH AI"; const body = document.createElement("div"); body.className = "message-body"; liveArticle.append(label, body); messages.append(liveArticle); welcome.hidden = true; }
        liveArticle.querySelector(".message-body").textContent = streamedText; scrollToEnd();
      };
      const handleEvent = (line) => {
        if (!line.startsWith("data: ")) return;
        const event = JSON.parse(line.slice(6));
        if (event.type === "delta") showToken(event.text);
        if (event.type === "error") throw new Error(event.error);
        if (event.type === "done") completed = true;
      };
      while (true) { const { value, done } = await reader.read(); buffer += decoder.decode(value || new Uint8Array(), { stream: !done }); const lines = buffer.split("\n"); buffer = lines.pop() || ""; for (const line of lines) handleEvent(line.trimEnd()); if (done) break; }
      if (buffer.trim()) handleEvent(buffer.trimEnd());
      if (!completed) throw new Error("The stream ended before the reply finished. Please try again.");
      if (liveArticle) liveArticle.remove(); appendMessage("assistant", streamedText);
    }
    if (streamedText && settings.voice && "speechSynthesis" in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(streamedText)); }
  } catch (error) {
    if (liveArticle) liveArticle.remove();
    if (error.name !== "AbortError") appendMessage("assistant", error.message || "I couldn’t connect just now. Your message is still visible above—please try again.");
  } finally { currentAbortController = undefined; setBusy(false); input.focus(); }
}
function resizeInput() { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 180)}px`; }
function startVoice() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) { alert("Voice input isn’t supported in this browser. You can still type your message."); return; }
  recognition = new SpeechRecognition(); recognition.lang = navigator.language || "en-US"; recognition.continuous = false;
  recognition.onresult = (event) => { input.value = event.results[0][0].transcript; resizeInput(); send(); };
  recognition.onerror = () => $("#voiceButton").classList.remove("recording");
  recognition.onend = () => $("#voiceButton").classList.remove("recording");
  $("#voiceButton").classList.add("recording"); recognition.start();
}
function setHistoryOpen(open) { $("#historyPanel").classList.toggle("open", open); }

sendButton.addEventListener("click", () => send());
stopButton.addEventListener("click", () => { currentAbortController?.abort(); window.speechSynthesis?.cancel?.(); });
input.addEventListener("input", resizeInput);
input.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); } });
$("#voiceButton").addEventListener("click", startVoice);
$("#settingsButton").addEventListener("click", () => dialog.showModal());
$("#newChatButton").addEventListener("click", createConversation);
$("#historyToggle").addEventListener("click", () => setHistoryOpen(!$("#historyPanel").classList.contains("open")));
$("#historyClose").addEventListener("click", () => setHistoryOpen(false));
$("#historySearch").addEventListener("input", renderConversationList);
$("#exportButton").addEventListener("click", exportConversations);
$("#clearButton").addEventListener("click", clearConversation);
$("#voiceToggle").checked = settings.voice; $("#memoryToggle").checked = settings.save;
$("#voiceToggle").addEventListener("change", (event) => { settings.voice = event.target.checked; localStorage.setItem(settingKey, JSON.stringify(settings)); });
$("#memoryToggle").addEventListener("change", (event) => {
  settings.save = event.target.checked; localStorage.setItem(settingKey, JSON.stringify(settings));
  if (settings.save) persist(); else { localStorage.removeItem(conversationsKey); localStorage.removeItem(activeKey); localStorage.removeItem(historyKey); renderConversationList(); }
});
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
document.querySelectorAll("[data-prompt]").forEach((button) => button.addEventListener("click", () => send(button.dataset.prompt)));
renderHistory(); renderConversationList(); input.focus();
fetch("/api/health").then((response) => response.json()).then((status) => {
  const indicator = $("#serviceStatus"); if (!indicator) return;
  indicator.innerHTML = status.aiConfigured ? '<span class="status-dot"></span> Ready to think with you' : '<span class="status-dot status-dot-off"></span> AI service needs setup';
  indicator.title = status.aiConfigured ? "AI connection is ready" : "The server owner needs to configure the AI provider key.";
}).catch(() => { const indicator = $("#serviceStatus"); if (indicator) indicator.innerHTML = '<span class="status-dot status-dot-off"></span> Connection unavailable'; });
