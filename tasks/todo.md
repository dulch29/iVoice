# Task Breakdown: Project iVoice (2-Person Production & Fun Expansion)

> Plan & architecture context: [plan.md](./plan.md)

---

## Phase 1: Foundation & Production Safety

### Task 1: API Rate Limit & Optional Passcode Gate
**Owner:** `[You]`
**Description:** Protect ElevenLabs and Gemini API credits on production (`ivoice-pi.vercel.app`) with an in-memory per-IP rate limiter and an optional `IVOICE_ACCESS_CODE` passcode check.

**Acceptance criteria:**
- [ ] `/api/story/turn` and `/api/voice/tts` enforce a configurable per-IP limit (e.g., 30 req/min for story, 80 req/min for TTS) and return HTTP `429` with a clean Thai error message.
- [ ] When `IVOICE_ACCESS_CODE` is set in env, requests without a matching `x-ivoice-code` header return `401`; when unset, the game stays open without prompting.
- [ ] UI shows a minimal passcode prompt only if the server returns `401`.

**Verification:**
- [ ] `npx tsc --noEmit` and `npm run build` pass.
- [ ] Manual check: rapid requests trigger `429`; setting `IVOICE_ACCESS_CODE` blocks unauthorized calls.

**Dependencies:** None

**Files likely touched:**
- `src/lib/security/rate-limit.ts` *(new)*
- `src/app/api/story/turn/route.ts`
- `src/app/api/voice/tts/route.ts`
- `.env.example`

**Estimated scope:** Small (3–4 files)

---

### Task 2: Multi-Story Registry & Story Authoring Template
**Owner:** `[You]`
**Description:** Decouple `director.ts`, `tts.ts`, and `/api/story/turn` from the hardcoded `CLUBROOM_404_BLUEPRINT` by introducing a central `StoryRegistry` so new episodes can be added as standalone files.

**Acceptance criteria:**
- [ ] `src/stories/registry.ts` exports `STORIES`, `getStoryById(id)`, and `listStorySummaries()`.
- [ ] `director.ts`, `tts.ts`, and `/api/story/turn/route.ts` resolve `blueprint` dynamically from `storyId` (including per-story `cast` voice overrides).
- [ ] `docs/STORY_AUTHORING.md` documents how to write a new episode (`truthSheet`, `cast`, `initialWorldState`, `openingTurn`, `endings`) in 10 minutes.

**Verification:**
- [ ] `npm run test:story`, `npx tsc --noEmit`, and `npm run build` pass.
- [ ] Existing `clubroom-404` plays identically via registry lookup.

**Dependencies:** None

**Files likely touched:**
- `src/stories/registry.ts` *(new)*
- `docs/STORY_AUTHORING.md` *(new)*
- `src/lib/ai/director.ts`
- `src/lib/ai/tts.ts`
- `src/app/api/story/turn/route.ts`

**Estimated scope:** Medium (4–5 files)

---

### Task 3: Save/Resume & Endings Collection (`ปลดล็อกฉากจบ`)
**Owner:** `[Friend]`
**Description:** Persist active `GameState` and unlocked endings per story in `localStorage` so players never lose progress on refresh and are motivated to replay and collect all endings.

**Acceptance criteria:**
- [ ] Active run auto-saves on every turn; start screen shows `"เล่นต่อ (23:51)"` alongside `"เริ่มเรื่องใหม่"` when an unfinished save exists.
- [ ] Reaching an ending records `endingId` into `localStorage` and displays unlocked count (`ปลดล็อกฉากจบแล้ว X / 5 แบบ`) in the Notes drawer and Start screen.
- [ ] Guarded for SSR (`typeof window !== 'undefined'`) with zero hydration warnings.

**Verification:**
- [ ] `npx tsc --noEmit`, `npm run lint`, and `npm run build` pass.
- [ ] Manual check: refresh mid-game → resume at exact clock, clues, and `worldState`.

**Dependencies:** None

**Files likely touched:**
- `src/lib/storage/progress.ts` *(new)*
- `src/components/GameStage.tsx`

**Estimated scope:** Small (2 files)

---

### Checkpoint 1: After Tasks 1–3
- [ ] `npm run test:story`, `npx tsc --noEmit`, `npm run lint`, and `npm run build` all pass.
- [ ] Multi-story lookup works cleanly and progress persists across page reloads.
- [ ] Review PRs together on Vercel Preview URLs before Phase 2.

---

## Phase 2: Hands-Free Driving Mode & Endless Replayability

### Task 4: Hands-Free / Driving Mode (Auto-Listen + Wake Lock)
**Owner:** `[You]`
**Description:** Make the game genuinely playable eyes-free while driving: automatically open the microphone after AI finishes speaking, add voice commands, keep the screen awake, and provide a giant eyes-free tap target.

**Acceptance criteria:**
- [ ] Toggle `"โหมดขับรถ / แฮนด์ฟรี"` on the stage: when active, finishing an AI voice turn plays a soft ready chime and automatically starts Thai speech recognition for 7 seconds.
- [ ] Recognizes voice commands locally before hitting `/api/story/turn`: `"ฟังซ้ำ"` (replays last segment), `"หยุดก่อน"` (pauses auto-listen), `"ขอคำใบ้"` (asks AI for a subtle hint).
- [ ] Uses `navigator.wakeLock.request('screen')` when supported and turns the main stage area into an eyes-free tap-to-speak/interrupt zone.

**Verification:**
- [ ] `npx tsc --noEmit`, `npm run lint`, and `npm run build` pass.
- [ ] Manual check on mobile/desktop: complete a 3-turn session using voice only without clicking choices.

**Dependencies:** Task 3

**Files likely touched:**
- `src/components/GameStage.tsx`
- `src/lib/audio/soundscape.ts`

**Estimated scope:** Medium (2–3 files)

---

### Task 5: Episode #2 Cartridge (**「คลื่นแทรกบนทางด่วนตีสอง」**) + Story Selector
**Owner:** `[Friend]`
**Description:** Author a second complete playable episode set inside a car on an empty expressway at 2:00 AM (fits driving/late-night boredom perfectly) and add a minimal Tape Selector on the start screen.

**Acceptance criteria:**
- [ ] `src/stories/highway-2am.ts` defines a full `StoryBlueprint` with `truthSheet`, 4 distinct voices (Narrator, GPS/Radio Ghost, Passenger, Toll-Booth Caller), `initialWorldState`, `openingTurn`, and 4–5 endings.
- [ ] Registered in `src/stories/registry.ts` and selectable on the start screen (`StorySelector.tsx`) with unlocked-ending counts per tape.
- [ ] Plays end-to-end with ElevenLabs `eleven_v3` tags and World-State mutations.

**Verification:**
- [ ] `npx tsc --noEmit`, `npm run lint`, and `npm run build` pass.
- [ ] Manual check: switch between *Clubroom 404* and *Highway 2AM* on the start screen and play 3 turns of Episode #2.

**Dependencies:** Task 2

**Files likely touched:**
- `src/stories/highway-2am.ts` *(new)*
- `src/stories/registry.ts`
- `src/components/StorySelector.tsx` *(new)*
- `src/components/GameStage.tsx`

**Estimated scope:** Medium (4 files)

---

### Task 6: Dynamic Horror Atmosphere & ElevenLabs SFX v3 Pack
**Owner:** `[Friend]`
**Description:** Make `WorldState` changes *feel* visceral in audio and subtle visuals, and generate highway/car SFX cues using ElevenLabs SFX v3 (`npm run generate:sfx`).

**Acceptance criteria:**
- [ ] Add new SFX/ambient cues (`car_rain_loop.mp3`, `radio_static.mp3`, `car_horn_distant.mp3`, `brakes_screech.mp3`) generated via `scripts/generate-sfx.mjs` and wired into `soundscape.ts`.
- [ ] When `worldState.lightsOn === false`, the stage smoothly dims (`bg-black`) with subtle tension contrast; discovering a new clue triggers a quiet non-intrusive audio/visual cue.
- [ ] Audio ducking and cue volumes are balanced so Thai voices remain crystal clear over rain/car ambience.

**Verification:**
- [ ] `npx tsc --noEmit` and `npm run build` pass.
- [ ] Manual headphone check: verify all new MP3s load cleanly with zero clipping.

**Dependencies:** Task 5

**Files likely touched:**
- `scripts/generate-sfx.mjs`
- `public/audio/ambient/*`, `public/audio/sfx/*`
- `src/lib/audio/soundscape.ts`
- `src/components/GameStage.tsx`

**Estimated scope:** Small (3–4 files + audio assets)

---

### Task 7: Endless "สุ่มเรื่องใหม่ตอนเบื่อ" Procedural Episode Generator
**Owner:** `[You]`
**Description:** Let bored players speak or type any theme (e.g., *"โรงพยาบาลร้างต่างจังหวัด"*, *"ติดลิฟต์คนเดียว"*, *"เพื่อนร่วมงานแปลกๆ กะดึก"*) and generate a complete playable `StoryBlueprint` (`truthSheet` + `initialWorldState` + `openingTurn`) on the fly.

**Acceptance criteria:**
- [ ] `POST /api/story/generate` accepts `{ prompt: string }` and uses `gemini-3.5-flash-lite` + Zod validation to return a valid `StoryBlueprint` with 4 cast roles mapped to `narrator | mint | knight | tape` voices.
- [ ] Start screen / Story Selector includes a minimal `"สร้างเรื่องใหม่ตามใจคุณ"` voice/text trigger.
- [ ] Generated episode plays seamlessly through the existing World-State Game Master loop (`turn/route.ts`) and saves in `localStorage`.

**Verification:**
- [ ] `npx tsc --noEmit`, `npm run lint`, and `npm run build` pass.
- [ ] Manual check: speak a custom theme → play 4 turns → reach a coherent ending.

**Dependencies:** Task 2

**Files likely touched:**
- `src/app/api/story/generate/route.ts` *(new)*
- `src/lib/ai/episode-generator.ts` *(new)*
- `src/components/StorySelector.tsx`
- `src/components/GameStage.tsx`

**Estimated scope:** Medium (4 files)

---

### Checkpoint 2: After Tasks 4–7
- [ ] Hands-Free Driving Mode works eyes-free with auto-listen & voice commands.
- [ ] Both curated episodes + Endless Episode Generator run smoothly with real ElevenLabs SFX & voices.
- [ ] `npm run test:story`, `npx tsc --noEmit`, `npm run lint`, and `npm run build` pass.

---

## Phase 3: Production Launch Polish

### Task 8: Health Endpoint, Spoiler-Free Share Card & Mobile QA
**Owner:** `[You + Friend]`
**Description:** Add production observability, a spoiler-free share button at endings for LINE/Discord, OpenGraph metadata for clean link previews, and final mobile audio/mic verification.

**Acceptance criteria:**
- [ ] `GET /api/health` returns `{ ok: true, llmConfigured, ttsConfigured, storiesCount }` without leaking secrets.
- [ ] Ending screen has `"คัดลอกผลลัพธ์ไปอวดเพื่อน"` copying a clean spoiler-free summary (Story title, time survived, ending title, clues count, and URL).
- [ ] `src/app/layout.tsx` includes OpenGraph metadata (`og:title`, `og:description`) for Thai social link previews.

**Verification:**
- [ ] `npm run test:story`, `npx tsc --noEmit`, `npm run lint`, and `npm run build` pass.
- [ ] Manual check on `https://ivoice-pi.vercel.app` from a phone browser (iOS Safari / Android Chrome).

**Dependencies:** Checkpoint 2

**Files likely touched:**
- `src/app/api/health/route.ts` *(new)*
- `src/components/GameStage.tsx`
- `src/app/layout.tsx`

**Estimated scope:** Small (3 files)

---

### Checkpoint 3: Production Launch Ready
- [ ] All 8 tasks checked off and verified on Vercel production (`https://ivoice-pi.vercel.app`).
- [ ] Rate limiting and `ELEVENLABS_API_KEY` credit limit confirmed active.
