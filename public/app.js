alert("VOH AI JS LOADED - v3.5");

// =====================
// STORAGE / MEMORY
// =====================
let chatHistory = JSON.parse(localStorage.getItem("voh_history") || "[]");

// =====================
// SETTINGS
// =====================
let voiceEnabled = JSON.parse(localStorage.getItem("voiceEnabled"));
if (voiceEnabled === null) voiceEnabled = true;

let speechRate = parseFloat(localStorage.getItem("speechRate")) || 1;

let typingEnabled = JSON.parse(localStorage.getItem("typingEnabled"));
if (typingEnabled === null) typingEnabled = true;

let autoScroll = JSON.parse(localStorage.getItem("autoScroll"));
if (autoScroll === null) autoScroll = true;

let saveConversations = JSON.parse(localStorage.getItem("saveConversations"));
if (saveConversations === null) saveConversations = true;

// =====================
// AI STATE CONTROL
// =====================
let isStreaming = false;
let recognition = null;
let currentAbortController = null;

// =====================
// INIT UI BINDINGS
// =====================
window.addEventListener("DOMContentLoaded", () => {
  const input = document.getElementById("userInput");
  const sendBtn = document.querySelector(".sendBtn");

  if (input && sendBtn) {
    sendBtn.addEventListener("click", () => handleUserInput());

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleUserInput();
    });
  }
});

// =====================
// INPUT HANDLER
// =====================
function handleUserInput() {
  const input = document.getElementById("userInput");
  if (!input) return;

  const text = input.value.trim();
  if (!text) return;

  input.value = "";

  sendMessage(text, "user");
  getAIResponse(text);
}

// =====================
// VOICE INPUT (STT)
// =====================
function startVoice() {
  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    alert("Voice not supported in this browser");
    return;
  }

  recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  recognition.continuous = false;

  recognition.onresult = (event) => {
    const text = event.results[0][0].transcript;
    sendMessage(text, "user");
    getAIResponse(text);
  };

  recognition.start();
  console.log("[VOH] Listening...");
}

function stopVoice() {
  if (recognition) {
    recognition.stop();
    console.log("[VOH] Voice stopped");
  }
}

// =====================
// VOICE OUTPUT (TTS)
// =====================
function speak(text) {
  if (!voiceEnabled) return;

  const speech = new SpeechSynthesisUtterance(text);
  speech.rate = speechRate;
  speech.lang = "en-US";

  window.speechSynthesis.speak(speech);
}

// =====================
// SETTINGS
// =====================
function toggleSettings() {
  const panel = document.getElementById("settingsPanel");
  if (!panel) return;

  panel.classList.toggle("show");
}

// =====================
// CHAT RENDER ENGINE
// =====================
function renderMessage(role, text) {
  const chat = document.getElementById("chat");
  if (!chat) return;

  const msg = document.createElement("div");
  msg.className = `msg ${role === "user" ? "user" : "ai"}`;
  msg.innerText = text;

  chat.appendChild(msg);

  if (autoScroll) chat.scrollTop = chat.scrollHeight;

  if (saveConversations) {
    chatHistory.push({ role, text });
    localStorage.setItem("voh_history", JSON.stringify(chatHistory));
  }
}

// =====================
// TYPING ANIMATION
// =====================
function typeMessage(text, role) {
  if (!typingEnabled) return renderMessage(role, text);

  const chat = document.getElementById("chat");
  if (!chat) return;

  const msg = document.createElement("div");
  msg.className = `msg ${role === "user" ? "user" : "ai"}`;
  chat.appendChild(msg);

  let i = 0;

  const interval = setInterval(() => {
    msg.innerText += text[i];
    i++;

    if (autoScroll) chat.scrollTop = chat.scrollHeight;

    if (i >= text.length) {
      clearInterval(interval);
      if (role === "ai") speak(text);
    }
  }, 12);
}

// =====================
// MESSAGE ENGINE
// =====================
async function sendMessage(text, role = "user") {
  if (!text) return;

  // show user message immediately
  renderMessage("user", text);

  try {
    const res = await fetch("https://establishment-issued-manufacturer-lincoln.trycloudflare.com/chat", {
  method: "POST",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    message: "hello",
    sessionId: "voh-user"
  })
})
.then(res => res.json())
.then(data => {
  console.log("VOH REPLY:", data.reply);
})
.catch(err => {
  console.error("VOH ERROR:", err);
});

    // AI response
    renderMessage("ai", data.reply);

  } catch (err) {
    console.error("VOH FRONTEND ERROR:", err);
    renderMessage("ai", "⚠️ Cannot connect to VOH server");
  }
}

// =====================
// AI ENGINE (BACKEND READY)
// =====================
async function getAIResponse(message) {
  if (isStreaming) return;

  isStreaming = true;

  try {
    // TEMP PLACEHOLDER (we will connect OpenAI backend later)
    const fakeReply = `I understand: ${message}`;

    setTimeout(() => {
      sendMessage(fakeReply, "ai");
      isStreaming = false;
    }, 600);

  } catch (err) {
    console.error("[VOH AI ERROR]", err);
    isStreaming = false;
  }
}

// =====================
// UTILITIES
// =====================
function clearMemory() {
  chatHistory = [];
  localStorage.removeItem("voh_history");
  console.log("[VOH] Memory cleared");
}

// =====================
// INIT
// =====================
console.log("VOH AI v3.5 READY");

