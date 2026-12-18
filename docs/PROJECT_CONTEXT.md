# Project iVoice — Project Context

**Project iVoice** (`ivoice` v0.1.0) is an audio-first Thai interactive storytelling, mystery, social deduction, and horror web game. Players interact via voice or text across **Solo**, hands-free **Driving Mode**, and **2–6 player Co-op** (optional Werewolf-lite secret roles, simultaneous blind actions, and suspect voting), or embed the engine into external games and bots via the headless REST API (`/api/v1/*`) and live playground (`/sdk`).

- **Stack:** Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `5`, Tailwind CSS `4`, Zod `4.6.7`, `@google/genai`, `inkjs`, `msedge-tts`, `@vercel/blob`, Vitest, Playwright.

---

## Start Here (Knowledge Graph & Context Pointers)

Query the shared repository knowledge graph before running broad file searches (`1,201` nodes, `3,078` edges, `62` communities):

- **Graph entrypoints:** `graphify-out/GRAPH_REPORT.md` and `graphify-out/graph.json`
- **Query command:** `graphify query "<question>"`
- **Incremental refresh (after finishing a feature or editing docs/images):** `/graphify --update`

Load the target document for your task branch:

| Task Scope | Read First |
| --- | --- |
| Editing Next.js APIs, routing, or config | `node_modules/next/dist/docs/` (via `AGENTS.md`; Next.js 16 has breaking changes) |
| Editing UI, stage layout, or visual styling | `.agent/rules/ivoice.md`, `.agent/skills/antislop-ui/SKILL.md` |
| Writing or editing episodes & AI Director rules | `docs/STORY_DESIGN_RULES.md`, `docs/STORY_AUTHORING.md` |
| Working on Paimon companion, dual visual modes, or minimap | `docs/superpowers/specs/2026-12-13-paimon-realtime-map-design.md` |
| Working on two-frame director or Custom Episode Studio | `docs/superpowers/specs/2026-12-11-ivoice-gameplay-overhaul-design.md` |
| Integrating external engines (Unity, Roblox, Web, Bots) | `docs/EMBED_AND_SDK.md` |
| Running the local GPU Thai TTS server | `scripts/local-tts/README.md` |

---

## Architecture & Core Modules

### 1. Frontend Stage & UI
- **Entry & Stage Containers:** `src/app/page.tsx` → `src/components/GameStage.tsx` (Solo) and `src/components/MultiplayerLobby.tsx` / `src/components/MultiplayerStage.tsx` (Co-op).
- **Stage Subcomponents (`src/components/stage/`):** `MinimalMinimap.tsx`, `StageHeader.tsx`, `StageActionBar.tsx`, `StageNotesDrawer.tsx`, `useVoiceInput.ts`, and `useVoicePlayback.ts`.
- **Headless SDK Playground:** `src/app/sdk/page.tsx` (`src/components/SdkPlayground.tsx`).

### 2. AI Game Master & Narrative Engine
- **AI Director (`src/lib/ai/director.ts`):** `generateNextTurn()` drives a Bounded Sandbox across two narrative frames (`storyline` vs `diverged`) and applies single-call `mapDelta` updates via `src/lib/story/scene-map.ts`.
- **Deterministic Fallback:** `inkjs` engine (`src/lib/narrative/ink-engine.ts`) and Demo Mode take over when LLM keys are absent.
- **Custom Episodes:** `src/lib/ai/episode-generator.ts` and `src/components/CustomEpisodeStudio.tsx` generate custom episodes via AI and support `.ivoice.json` cartridge export/import.

### 3. Built-in Episodes (`src/stories/registry.ts`)
1. `rubber-plantation` (`src/stories/rubber-plantation.ts`, `src/stories/rubber-plantation-rules.ts`) — current default showcase episode (*บ้านร้างในป่ายาง*), featuring the Paimon eye-witness companion, realtime `sceneMap`, side zones, difficulty/winnability rules, and 10 zone artworks in `public/images/rubber-house/`.
2. `clubroom-404` (`src/stories/clubroom-404.ts`, `src/stories/clubroom-404.ink.ts`)
3. `highway-2am` (`src/stories/highway-2am.ts`)
4. `apartment-904` (`src/stories/apartment-904.ts`)
5. `vault-b2` (`src/stories/vault-b2.ts`, social thriller)

### 4. TTS Cascade & Spatial Audio
- **TTS Pipeline (`src/lib/ai/tts.ts`):** Cascades across Local GPU F5-TTS-Thai (`scripts/local-tts/server.py`) → ElevenLabs (`eleven_v3`) → Gemini TTS → OpenAI → Azure → Edge (`msedge-tts`) → gTTS → Browser `th-TH` fallback.
- **TTS Helpers:** `src/lib/ai/thai-tts-normalize.ts`, `src/lib/ai/tts-cache.ts` (L2 Vercel Blob cache), `src/lib/ai/gemini-keys.ts`, and `src/lib/ai/elevenlabs-keys.ts` (automatic multi-key failover).
- **Soundscape & DSP (`src/lib/audio/soundscape.ts`):** `HorrorAudioEngine` handles Web Audio API ambient loops, `StereoPannerNode` spatial ducking, voice DSP (`VoiceDspProfile`), and SFX assets in `public/audio/`.

### 5. Multiplayer, Persistence & API Surface
- **Co-op Room Store (`src/lib/multiplayer/room-store.ts`):** 4-character room codes, up to 6 players, simultaneous blind `pendingActions`, optional secret roles (`survivor` vs `saboteur` / `Chaos Agent`), and suspect voting; persists via Upstash Redis / Vercel KV → Vercel Blob CAS → In-memory.
- **Local Storage:** `src/lib/storage/progress.ts` (auto-save and unlocked endings) and `src/lib/storage/options.ts`.
- **Security:** `src/lib/security/rate-limit.ts` (per-IP rate limiting) and `src/lib/security/client-auth.ts` (optional `IVOICE_ACCESS_CODE` gate).
- **API Routes (`src/app/api/`):** `story/turn`, `story/generate`, `voice/tts`, `health`, `rooms/*`, and CORS-enabled headless SDK `v1/*` (`stories`, `sessions/start`, `sessions/turn`, `tts`).

---

## Non-Obvious Rules & Pitfalls

- **UI Aesthetic:** Use the monochromatic dark Zinc baseline (`#09090B` bg, `#111114` surface, `#27272A` 1px borders, `#F4F4F5` foreground) with strictly one crimson accent (`#B91C1C`); keep the listening stage voice-first with flat 1px borders and avoid gradients or glassmorphism.
- **TTS Acting Tags:** ElevenLabs `eleven_v3` uses inline acting tags (`[whispers]`, `[nervous]`, `[gasps]`, `[sighs]`, `[pauses]`, `...`); keep SSML `<break>` tags out of `eleven_v3` inputs.
- **Next.js 16 `AGENTS.md`:** Preserve the `<!-- BEGIN:nextjs-agent-rules -->` block in `AGENTS.md` because `next dev` regenerates it automatically.
- **Zero-Key Demo Mode:** The app runs without API keys using deterministic fallback logic and browser `th-TH` speech synthesis.
- **Team Graphify Git Workflow:** `graphify-out/cache/` and `graphify-out/.graphify_*` (except `.graphify_labels.json`) are gitignored. On merge conflicts in `graphify-out/`, accept one side and run `/graphify --update` instead of editing generated JSON manually.
- **Secrets:** Keep `.env.local` untracked and never print API keys in logs or outputs.

---

## Verification Commands

```bash
npx tsc --noEmit
npm run lint
npm test
npm run test:story
npm run build
npm run test:e2e
```
