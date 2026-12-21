# Project iVoice

Audio-First Thai Interactive **Storytelling, Mystery, Social Deduction & Horror** web game — playable solo, hands-free in Driving Mode, or with 2–6 friends in Co-op.

Built with **Next.js 16 (App Router + TypeScript + Tailwind CSS 4)**, **AI Game Master (`director.ts`)** with Bounded Sandbox rules, **Expressive Thai TTS Cascade** (Local F5-TTS-Thai → ElevenLabs → Gemini TTS → Edge → gTTS → Browser fallback), and **Web Audio API** procedural soundscape & DSP.

---

## Core Features

- **4 Built-in Episodes + Custom AI Episode Generator + Cartridge JSON:** Play *Clubroom 404*, *Highway 2AM*, *Apartment 904*, or *Vault B2 (Social Thriller)*, generate custom tapes via AI, and Export/Import `.ivoice.json` cartridges.
- **5 Supported Story Themes:** `classic-horror`, `psychological-horror`, `mystery`, `social-thriller` (non-ghost deduction/heist/betrayal), and `panic-comedy` (serious horror atmosphere + chaotic multiplayer betrayal).
- **Solo, Driving Mode & Co-op (2–6P Werewolf-Lite / Party):** Simultaneous blind action submission (`pendingActions`), optional per-player secret roles (`survivor` vs `saboteur` / `Chaos Agent`) + `selfSecretWhisper`, crisis countdowns, and post-game Role Reveal.
- **Headless Plug-in Engine API (`/api/v1/*`) & Live Playground (`/sdk`):** Plug iVoice's AI story director and Thai TTS into Unity, Roblox, Web games, or Discord/LINE Bots via stateless CORS REST endpoints with structured `events[]`.
- **Design & SDK Docs:**
  - [Plug-in Engine & SDK Guide (`docs/EMBED_AND_SDK.md`)](./docs/EMBED_AND_SDK.md) — REST API reference + Unity C#, Roblox Luau, Web JS, and Bot snippets.
  - [Story Design Rules (`docs/STORY_DESIGN_RULES.md`)](./docs/STORY_DESIGN_RULES.md) — Canonical rules shared by human authors and the AI Game Master.
  - [Story Authoring Guide (`docs/STORY_AUTHORING.md`)](./docs/STORY_AUTHORING.md) — Blueprint schema and cast setup.
  - [Claude Brainstorm Brief (`docs/CLAUDE_BRAINSTORM_BRIEF.md`)](./docs/CLAUDE_BRAINSTORM_BRIEF.md) — Game design evolution brief for Werewolf/Social Deduction & Panic Chaos modes.

---

## Quick Start (2 Minutes)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

- **LLM Key Pool (`GEMINI_API_KEYS` or `GEMINI_API_KEY`):** Powers the AI Game Master (`director.ts`) and custom episode generator (`episode-generator.ts`) with automatic key rotation.
- **TTS Key Pool (`ELEVENLABS_API_KEYS` / `GEMINI_API_KEYS` / `IVOICE_LOCAL_TTS_URL`):** Supports multi-key ElevenLabs & Gemini TTS failover, or a local GPU F5-TTS-Thai server (`scripts/local-tts/`).
- **Without API Keys:** Runs in deterministic **Demo Mode** with browser Thai speech synthesis (`th-TH`) and the full Web Audio soundscape.

---

## Verification

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
npm run test:e2e
```
