# Implementation Plan: Project iVoice — Production & Endless Hands-Free Expansion

## Overview

**Project iVoice** currently works as a playable MVP (*「ห้องชมรมชั้น 4 หลังเที่ยงคืน」*) with ElevenLabs `eleven_v3` Thai voice acting, ElevenLabs SFX v3 horror foley, spatial stereo panning, and a World-State AI Game Master (`gemini-3.5-flash-lite`).

This plan scales Project iVoice from a single-episode demo into a **production-ready, endlessly replayable, hands-free audio game** you can play anytime — when bored or **while driving** — built cleanly by a **2-person team** with zero merge conflicts.

---

## Team Split & Zero-Conflict Ownership

| Role | Focus | Primary Folders |
|---|---|---|
| **Person A (You — Engineering & Production)** | Hands-Free Driving Mode, Multi-Story Registry, Endless Episode Generator, Rate Limit/Passcode, Telemetry | `src/lib/ai/`, `src/lib/security/`, `src/app/api/`, `src/stories/registry.ts` |
| **Person B (Friend — Game Design & Immersion)** | Story Authoring (Episode #2), Dynamic Horror Atmosphere, ElevenLabs SFX v3 Pack, Endings Collection & Fun QA | `src/stories/*.ts`, `public/audio/`, `src/lib/audio/`, `src/components/` |

> **GitHub Workflow:** Branch per task (`feat/task-N-short-name`) → open PR into `master` → test using Vercel's automatic Preview URL → merge.

---

## Architecture Decisions

1. **Hands-Free "Auto-Listen" Loop (Driving Mode):**
   - Players cannot look at a screen or hold `Spacebar` while driving.
   - When Driving Mode is enabled: AI finishes speaking → subtle audio chime plays → microphone opens automatically for 7 seconds → player speaks naturally (including voice commands like `"ฟังซ้ำ"`, `"หยุดก่อน"`, `"ขอคำใบ้"`) → AI responds.
   - Uses browser **Screen Wake Lock API** (`navigator.wakeLock`) and a single oversized eyes-free tap zone (`Tap anywhere to interrupt / speak`).
2. **Cartridge Registry + Endless Procedural Episode Generator:**
   - Curated episodes live as self-contained cartridges in `src/stories/` registered via `src/stories/registry.ts` (starting with *Clubroom 404* and Episode #2: *「คลื่นแทรกบนทางด่วนตีสอง」*).
   - For endless replayability when bored, an on-the-fly generator (`POST /api/story/generate`) lets the player speak any premise/mood and generates a fresh `TruthSheet` + `WorldState` + opening turn on the spot.
3. **Production Cost & Abuse Protection:**
   - Per-IP sliding-window rate limiting on `/api/story/turn` and `/api/voice/tts`, plus optional `IVOICE_ACCESS_CODE` gate so public deployments don't burn ElevenLabs/Gemini credits unexpectedly.
4. **Local-First Persistence:**
   - Auto-save `GameState` and unlocked endings (`ปลดล็อกฉากจบ X/N`) in `localStorage` so refreshing or resuming a drive never loses progress.

---

## Dependency Graph

```mermaid
flowchart TD
    T1["Task 1 [You · S]: Rate Limit & Passcode Gate"] --> CP1
    T2["Task 2 [You · M]: Multi-Story Registry"] --> CP1
    T3["Task 3 [Friend · S]: Save/Resume & Endings Collection"] --> CP1

    CP1["Checkpoint 1: Safe Multi-Story Foundation"]

    CP1 --> T4["Task 4 [You · M]: Hands-Free Driving Mode"]
    CP1 --> T5["Task 5 [Friend · M]: Episode #2 + Story Selector"]
    CP1 --> T6["Task 6 [Friend · S]: Dynamic Atmosphere & SFX Pack"]
    T2 --> T7["Task 7 [You · M]: Endless Episode Generator"]

    T4 --> CP2["Checkpoint 2: Driving Mode & Multi-Episode"]
    T5 --> CP2
    T6 --> CP2
    T7 --> CP2

    CP2 --> T8["Task 8 [You+Friend · S]: Health, Share Card & Mobile QA"]
    CP2 --> CP3["Checkpoint 3: Production Launch"]
```

---

## Task List

> Detailed task breakdowns by owner:
> - **Your Tasks (Engineering, AI & Hands-Free):** [tasks-you.md](./tasks-you.md)
> - **Friend's Tasks (Game Design, Story & Immersion):** [tasks-friend.md](./tasks-friend.md)
> - *(Combined reference: [todo.md](./todo.md))*

### Phase 1: Foundation & Production Safety
- [x] **Task 1 [You · S]:** API Rate Limit & Optional Passcode Gate
- [x] **Task 2 [You · M]:** Multi-Story Registry & Story Authoring Template
- [x] **Task 3 [Friend · S]:** Save/Resume & Endings Collection (`ปลดล็อกฉากจบ X/N`)
- [x] **Checkpoint 1:** Foundation verified (`test:story`, `tsc`, `lint`, `build`)

### Phase 2: Hands-Free Driving Mode & Endless Replayability
- [x] **Task 4 [You · M]:** Hands-Free / Driving Mode (Auto-Listen + Wake Lock + Voice Commands)
- [x] **Task 5 [Friend · M]:** Episode #2 (**「คลื่นแทรกบนทางด่วนตีสอง」**) + Story Selector UI
- [x] **Task 6 [Friend · S]:** Dynamic Horror Atmosphere & ElevenLabs SFX v3 Pack
- [x] **Task 7 [You · M]:** Endless "สุ่มเรื่องใหม่ตอนเบื่อ" Procedural Episode Generator
- [x] **Checkpoint 2:** Hands-free loop, Episode #2, and Endless Generator verified end-to-end

### Phase 3: Production Polish
- [x] **Task 8 [You + Friend · S]:** `/api/health`, Telemetry Logs, Spoiler-Free Share Card, Mobile QA & OG Tags
- [x] **Checkpoint 3:** Production launch checklist complete

### Phase 3B: Co-op Multiplayer Rooms (2–4 Players)
> Detailed plan: [plan-phase3-multiplayer.md](./plan-phase3-multiplayer.md)
- [ ] **Task M1–M5:** 4-Char Room Code Lobby, Simultaneous Co-op Actions, Multi-Player AI Weaving & Synced Audio Stage

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **ElevenLabs credit burn** when sharing URL | High | Per-IP rate limit + optional `IVOICE_ACCESS_CODE` + existing SHA-256 TTS cache |
| **Car cabin noise / TTS echo** in Driving Mode | High | Strict turn-taking (speaker stops before mic opens + chime), 7s timeout, tap-anywhere fallback |
| **iOS Safari AudioContext / Mic restrictions** | Medium | Require single initial tap (`เริ่มฟังเทป`), unlock `AudioContext` + `WakeLock` inside that gesture |
| **LLM JSON failure** on custom episodes | Medium | 1 automatic retry in `director.ts` + strict Zod validation + fallback to Demo Mode |
