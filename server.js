import express from "express";
import cors from "cors";
import OpenAI from "openai";

const app = express();

app.use(cors());
app.use(express.json());

// =====================
// ENV CHECK (IMPORTANT)
// =====================
if (!process.env.OPENROUTER_API_KEY) {
  console.warn("⚠️ Missing OPENROUTER_API_KEY in environment variables");
}

// =====================
// OPENROUTER CLIENT
// =====================
const client = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: "https://openrouter.ai/api/v1",
});

// =====================
// MEMORY (lightweight in-memory cache)
// NOTE: resets on server restart (normal for free hosting)
// =====================
const memory = new Map();

// =====================
// SYSTEM INSTRUCTION
// =====================
const SYSTEM_PROMPT =
  "You are VOH AI. Reply briefly (2-4 sentences). Be helpful, clear, and conversational.";

// =====================
// CHAT ROUTE
// =====================
app.post("/chat", async (req, res) => {
  try {
    const { message, sessionId = "default" } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    // get history
    const history = memory.get(sessionId) || [];

    // add user message
    history.push({ role: "user", content: message });

    // limit memory (performance + cost control)
    const trimmedHistory = history.slice(-6);

    // build input
    const input = [
      { role: "system", content: SYSTEM_PROMPT },
      ...trimmedHistory,
    ];

    // call model
    const response = await client.responses.create({
      model: "openai/gpt-4o-mini",
      input,
      max_output_tokens: 120,
    });

    const reply = response.output_text;

    // save assistant response
    history.push({ role: "assistant", content: reply });

    memory.set(sessionId, history.slice(-10));

    return res.json({
      reply,
      sessionId,
    });
  } catch (err) {
    console.error("VOH SERVER ERROR:", err);

    return res.status(500).json({
      error: "Server error. Try again later.",
    });
  }
});

// =====================
// HEALTH CHECK (Render uses this sometimes)
// =====================
app.get("/", (req, res) => {
  res.send("VOH AI is running 🚀");
});

// =====================
// START SERVER (RENDER SAFE)
// =====================
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`VOH AI running on port ${PORT}`);
});
