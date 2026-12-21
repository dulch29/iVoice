# Project iVoice — Agent Rules

## Stack & Architecture
- **Framework:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4)
- **Narrative Engine:** World-State Sandbox + AI Game Master (`gemini-3.5-flash-lite` in `src/lib/ai/director.ts`), with `inkjs` deterministic fallback (`src/lib/narrative/ink-engine.ts`) for Demo/Offline Mode.
- **Voice Acting (TTS):** ElevenLabs `eleven_v3` (`src/lib/ai/tts.ts`) with inline Thai acting tags (`[whispers]`, `[nervous]`, `[gasps]`, `[sighs]`, `[pauses]`, `...`) — never inject SSML `<break>` tags into `eleven_v3`.
- **Soundscape & Foley:** ElevenLabs SFX v3 (`public/audio/`) + Web Audio API (`src/lib/audio/soundscape.ts`) with `StereoPannerNode` spatial panning and automatic ducking.

## UI & Design Constraints
- **Minimal Voice-First Stage:** Voice interaction (`กดเพื่อพูดโต้ตอบ` / `Spacebar` PTT) is primary; text choices are quiet secondary prompts (`border-l`).
- **Palette:** Film Noir Analog Tape baseline (`#060607` bg, `#0E0E10` card, `#282623` 1px borders, `#E8E4DC` foreground, `#8C877E` muted) with strictly **one** dried-blood crimson accent (`#9E1B1B`).
- **Prohibited:** Purple/indigo gradients, glassmorphism (`backdrop-blur`), oversized pill buttons, or SaaS dashboard badges/progress bars on the listening stage.

## Team Ownership (2-Person Parallel Work)
- **Engineering & AI:** `tasks/tasks-you.md` (`src/lib/ai/`, `src/lib/security/`, `src/app/api/`, `src/stories/registry.ts`)
- **Game Design & Immersion:** `tasks/tasks-friend.md` (`src/stories/*.ts`, `public/audio/`, `src/lib/audio/`, `src/components/`)

## Mandatory Verification Before Push
```bash
npm run test:story
npx tsc --noEmit
npm run lint
npm run build
```

## Security
- Never commit `.env.local` or print API keys (`ELEVENLABS_API_KEY`, `GEMINI_API_KEY`).
