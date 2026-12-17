# My AI — Personal Chatbot

A private, web-based personal assistant built by extending the original repository's Kimi, Groq and FLUX provider integrations.

## Architecture

- Frontend: responsive HTML, CSS and vanilla JavaScript.
- Backend: Node.js 20+ and Express.
- Storage: SQLite via better-sqlite3.
- Providers: NVIDIA-hosted Kimi chat, Groq chat and NVIDIA FLUX image generation.
- Security: server-side provider credentials, password gate, signed HTTP-only session cookie, Helmet security headers and login throttling.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set a long unique `APP_PASSWORD` and a random `SESSION_SECRET` of at least 32 characters.
5. Add provider keys for the services you want to use.
6. Run `npm start` and open `http://localhost:3000`.

Generate a secret with `openssl rand -hex 32`. Never commit `.env`.

## Environment

See `.env.example`. `NVIDIA_API_KEY` is used for Kimi and FLUX; `GROQ_API_KEY` is used for Groq. Provider credentials are never sent to the browser.

## Database and deployment

SQLite is stored at `DB_PATH` (default `./data/chatbot.sqlite`). Production hosting must provide a persistent writable disk and backups for this directory. Set `NODE_ENV=production`, configure HTTPS at the hosting platform, and keep secrets in its environment-variable manager.

Build/start command: `npm install` / `npm start`.

## Current scope and limitations

- Personal, single-password access; not a multi-user account system.
- Chat history and message context are persisted locally in SQLite.
- Context passed to chat providers is limited to the latest 20 text messages.
- Chat requests return complete responses; streaming is not implemented yet.
- File uploads, long-term semantic memory, regenerate and response editing are not implemented yet.
- Image output is stored as base64 in SQLite; large image libraries may require object storage.
- Before public exposure, review provider model availability, API quotas, backup/restore, request rate limiting and operational monitoring.

## Original functionality retained

Kimi, Groq and FLUX provider selection remain available. The original browser-only key storage was replaced with server-side secrets for safer deployment.
