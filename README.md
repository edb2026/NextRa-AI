# NEXTRA AI

**From Idea to Execution.**

**[Open the app →](web/)**

NEXTRA AI is an "AI council" for entrepreneurs. You give one task, several models from different companies answer it independently and review each other, and you get one result with the points of disagreement marked. It also remembers your business, turns results into ready-to-use documents, and works in 20 languages.

## What works today (`web/`)

- Pick the result you want: my business, smarter answers, pictures, short videos, long videos, music.
- Get a ready message for your task, including the goal and the one-line business description you chose to share, then **Copy and open** it in your own AI app (ChatGPT, Claude, Gemini, Grok, Meta AI, DeepSeek, Copilot). It works with your own account and nothing goes through our server.
- Fallback "open website" button, notes about free versions, independence notice.
- Short onboarding and a 3-question level test. Everything is stored only on your device.
- AI council as step 3 (needs the worker and API keys, see below).
- English is the main language. Translations: English, Russian, Spanish. Other languages fall back to English. Right-to-left layout is ready for Arabic and Urdu.

## Status

Week 1: project skeleton. The council is a first draft (3 models → anonymous peer review → chairman summary). Not yet running without API keys.

## Structure

| Folder | Contents |
|---|---|
| `web/` | Static front end and translation files in `web/i18n/` |
| `worker/` | Cloudflare Worker with the council logic. API keys live only here |
| `docs/` | Task list, free-tier notes (working notes are in Russian) |

## Free stack

GitHub (code, Issues) · GitHub Pages or Cloudflare Pages (hosting) · Cloudflare Workers (backend) · Supabase (database and login, later) · Gemini API, Groq, OpenRouter (models on free tiers; see `docs/limits.md`).

## Run locally

1. Copy `worker/.dev.vars.example` to `worker/.dev.vars` and add your keys. This file is in `.gitignore`.
2. In `worker/`: `npx wrangler dev`
3. Check `API_URL` in `web/app.js`, then serve the front end: `npx serve web`

## Security rules

- API keys never go into the repository or the browser. Use `.dev.vars` locally and Cloudflare secrets in production (`wrangler secret put NAME`).
- Model names change often, so they live in `worker/wrangler.toml`, not in code.
- Before paid features, re-check each provider's free-tier terms (commercial use, user data).
