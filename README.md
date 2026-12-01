# VOH AI

A conversational assistant for everyday questions, explanations, brainstorming, writing, learning, and programming. VOH AI provides a focused chat experience with streamed replies, per-conversation context, voice input/output, local conversation history, search, and JSON export. It does not execute automation or claim to be unrestricted.

## Run locally

Requirements: Node.js 20 or later.

```sh
npm ci
OPENROUTER_API_KEY=your_key npm start
```

The server listens on `PORT` (default `3000`). Configure `OPENROUTER_API_KEY` as a private environment variable in the hosting provider; never place it in browser code or commit a `.env` file. Optional settings: `OPENROUTER_MODEL` (default `openai/gpt-4o-mini`) and `APP_URL` (the deployed app origin, used for OpenRouter attribution).

The application serves its interface from `public/`; the root `index.html` mirrors that page for simple static hosts. The API exposes `GET /api/health`, `POST /api/chat` (SSE stream), and `DELETE /api/chat/:sessionId`. Conversation context is held in server memory temporarily; saved transcripts are stored only in the user's browser unless the user exports them. Restarting the server clears server-side context.

## Quality checks

```sh
npm test
node --check server.js
node --check public/app.js
```

The tests use a local OpenAI-compatible mock; they do not require a real provider key.
