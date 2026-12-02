# Project iVoice

Audio-First Thai Supernatural Horror × Mystery web game (**「ห้องชมรมชั้น 4 หลังเที่ยงคืน」** / *Clubroom 404 After Midnight*).

Built with **Next.js (App Router + TypeScript + Tailwind CSS)**, **inkjs** deterministic narrative skeleton, **ElevenLabs `eleven_v3`** / **Gemini TTS** expressive Thai voice acting, and **Web Audio API** procedural soundscape.

---

## Quick Start (2 Minutes)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

- **Recommended Voice Setup (`ELEVENLABS_API_KEY`)**: Uses **ElevenLabs `eleven_v3`** with inline Thai acting tags (`[whispers]`, `[nervous]`, `[gasps]`, `[sighs]`, `[pauses]`, `...`) and parallel segment prefetching.
- **Recommended Story Setup (`GEMINI_API_KEY`)**: Uses **Gemini 3.5 Flash-Lite** as a 2-Stage Thai Horror Screenwriter constrained by the deterministic `inkjs` plot skeleton (plus Gemini TTS fallback if `ELEVENLABS_API_KEY` is unset).
- **Without API Keys**: Runs in **Ink Demo Mode** with browser Thai speech synthesis (`th-TH`) and the full Web Audio procedural horror soundscape.

---

## GitHub Team Ownership

| Folder | Owner / Responsibility |
|---|---|
| `src/stories/` | Ink narrative skeleton (`.ink.ts`), cast profiles, and demo scripts |
| `src/lib/narrative/` | `inkjs` compiler & deterministic state runner |
| `src/lib/ai/` | 2-Stage Thai Screenwriter (`director.ts`) & ElevenLabs/Gemini TTS adapters |
| `src/lib/audio/` | Web Audio procedural rain, tension drone, ducking, cassette hiss, and SFX |
| `src/components/` | Audio-first player UI, parallel TTS prefetch queue, waveform visualizer |
| `src/app/api/` | Next.js API routes (`/api/story/turn`, `/api/voice/tts`) |

---

## Verification

```bash
npx tsc --noEmit
npm run lint
npm run build
```
