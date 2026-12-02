# Your Tasks (Engineering, AI & Hands-Free)

> Architecture overview: [plan.md](./plan.md) · Friend's tasks: [tasks-friend.md](./tasks-friend.md)

**Your Primary Folders:** `src/lib/ai/`, `src/lib/security/`, `src/app/api/`, `src/stories/registry.ts`

---

## Phase 1: Foundation & Production Safety

### Task 1: API Rate Limit & Optional Passcode Gate
**Branch:** `feat/task-1-rate-limit-gate` · **Scope:** Small (3–4 files)

Protect ElevenLabs and Gemini API credits on production (`ivoice-pi.vercel.app`) with an in-memory per-IP rate limiter and an optional `IVOICE_ACCESS_CODE` passcode check.

**Acceptance criteria:**
- [ ] `/api/story/turn` and `/api/voice/tts` enforce a configurable per-IP limit (e.g., 30 req/min for story, 80 req/min for TTS) and return HTTP `429` with a clean Thai error message.
- [ ] When `IVOICE_ACCESS_CODE` is set in env, requests without a matching `x-ivoice-code` header return `401`; when unset, the game stays open without prompting.
- [ ] UI shows a minimal passcode prompt only if the server returns `401`.

**Files likely touched:**
- `src/lib/security/rate-limit.ts` *(new)*
- `src/app/api/story/turn/route.ts`
- `src/app/api/voice/tts/route.ts`
- `.env.example`

**Verification:** `npx tsc --noEmit && npm run build`

---

### Task 2: Multi-Story Registry & Story Authoring Template
**Branch:** `feat/task-2-story-registry` · **Scope:** Medium (4–5 files)

Decouple `director.ts`, `tts.ts`, and `/api/story/turn` from hardcoded `CLUBROOM_404_BLUEPRINT` by introducing a central `StoryRegistry` so your friend can drop in new episodes without touching AI/API code.

**Acceptance criteria:**
- [ ] `src/stories/registry.ts` exports `STORIES`, `getStoryById(id)`, and `listStorySummaries()`.
- [ ] `director.ts`, `tts.ts`, and `/api/story/turn/route.ts` resolve `blueprint` dynamically from `storyId` (including per-story `cast` voice overrides).
- [ ] `docs/STORY_AUTHORING.md` documents how to write a new episode (`truthSheet`, `cast`, `initialWorldState`, `openingTurn`, `endings`) in 10 minutes.

**Files likely touched:**
- `src/stories/registry.ts` *(new)*
- `docs/STORY_AUTHORING.md` *(new)*
- `src/lib/ai/director.ts`
- `src/lib/ai/tts.ts`
- `src/app/api/story/turn/route.ts`

**Verification:** `npm run test:story && npx tsc --noEmit && npm run build`

---

## Phase 2: Hands-Free Driving Mode & Endless Replayability

### Task 4: Hands-Free / Driving Mode (Auto-Listen + Wake Lock)
**Branch:** `feat/task-4-driving-mode` · **Scope:** Medium (2–3 files) · **Depends on:** Task 3

Make the game genuinely playable eyes-free while driving: automatically open the microphone after AI finishes speaking, add voice commands, keep the screen awake, and provide a giant eyes-free tap target.

**Acceptance criteria:**
- [ ] Toggle `"โหมดขับรถ / แฮนด์ฟรี"` on the stage: when active, finishing an AI voice turn plays a soft ready chime and automatically starts Thai speech recognition for 7 seconds.
- [ ] Recognizes voice commands locally before hitting `/api/story/turn`: `"ฟังซ้ำ"` (replays last segment), `"หยุดก่อน"` (pauses auto-listen), `"ขอคำใบ้"` (asks AI for a subtle hint).
- [ ] Uses `navigator.wakeLock.request('screen')` when supported and turns the main stage area into an eyes-free tap-to-speak/interrupt zone.

**Files likely touched:**
- `src/components/GameStage.tsx`
- `src/lib/audio/soundscape.ts`

**Verification:** `npx tsc --noEmit && npm run lint && npm run build` + 3-turn hands-free voice test.

---

### Task 7: Endless "สุ่มเรื่องใหม่ตอนเบื่อ" Procedural Episode Generator
**Branch:** `feat/task-7-endless-generator` · **Scope:** Medium (4 files) · **Depends on:** Task 2

Let bored players speak or type any theme (e.g., *"โรงพยาบาลร้างต่างจังหวัด"*, *"ติดลิฟต์คนเดียว"*) and generate a complete playable `StoryBlueprint` (`truthSheet` + `initialWorldState` + `openingTurn`) on the fly.

**Acceptance criteria:**
- [ ] `POST /api/story/generate` accepts `{ prompt: string }` and uses `gemini-3.5-flash-lite` + Zod validation to return a valid `StoryBlueprint` with 4 cast roles mapped to `narrator | mint | knight | tape` voices.
- [ ] Start screen / Story Selector includes a minimal `"สร้างเรื่องใหม่ตามใจคุณ"` voice/text trigger.
- [ ] Generated episode plays seamlessly through the existing World-State Game Master loop (`turn/route.ts`) and saves in `localStorage`.

**Files likely touched:**
- `src/app/api/story/generate/route.ts` *(new)*
- `src/lib/ai/episode-generator.ts` *(new)*
- `src/components/StorySelector.tsx`
- `src/components/GameStage.tsx`

**Verification:** `npx tsc --noEmit && npm run lint && npm run build` + live generation test.

---

## Phase 3: Production Polish

### Task 8A: Health Endpoint & Structured Telemetry
**Branch:** `feat/task-8-production-polish` · **Scope:** Small (2–3 files) · **Depends on:** Phase 2

Add production observability for Vercel Logs without leaking secrets.

**Acceptance criteria:**
- [ ] `GET /api/health` returns `{ ok: true, llmConfigured, ttsConfigured, storiesCount }` without exposing API keys.
- [ ] `director.ts` and `tts.ts` log structured turn latency and provider/fallback reason cleanly.

**Files likely touched:**
- `src/app/api/health/route.ts` *(new)*
- `src/lib/ai/director.ts`
- `src/lib/ai/tts.ts`

**Verification:** `npm run test:story && npx tsc --noEmit && npm run lint && npm run build`
