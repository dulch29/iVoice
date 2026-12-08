# Implementation Plan: Phase 4 — VHS Game Feel, Co-op Drama & Processing Scene

> Builds on: Phase 3 Co-op Rooms & Fears-to-Fathom Menu UI

## Goal

Elevate **iVoice** from a functional voice-horror web app into a tactile, unmistakable **Fears-to-Fathom-grade horror experience** across both Solo and Co-op (2–4 players) — without touching story scripts — while making AI off-script processing states feel diegetic, alive, and clearly responsive.

---

## Feature Breakdown (7 Packs)

### 1. Universal Story-Agnostic Processing State (Solo + Co-op, Works for All Future Stories)
**Problem:** When players go off-script, the AI takes 2–6s to respond. Hardcoding rain/car/tape wording doesn't fit future Psychological Horror or Mystery episodes, while static text looks frozen.
- **New Component:** `src/components/TurnProcessingBeat.tsx` (frameless, blends into the center stage; works identically for **any** theme — Classic Horror, Psychological Horror, Mystery, or Custom episodes)
- **Behavior (3 clear live-motion cues so players immediately know the system is working, not frozen):**
  1. **Active Waveform Motion (`WaveformVisualizer` `isProcessing` prop):** Instead of going flat while waiting, the center waveform visibly ripples with a low, tense breathing/signal wave.
  2. **Hairline Sweeping Progress Line (1–2px):** A sleek dark crimson/zinc tracking line continuously sweeping beneath the waveform (zero generic SaaS spinner, zero popup box).
  3. **Story-Neutral Status + Live Elapsed Counter:**
     - Compact monospace header: `● กำลังดำเนินเหตุการณ์ · 00:02` (live ticking seconds so it's unmistakable the app is alive).
     - Universal rotating tension lines (never tied to rain/car/tape; optionally overridable per episode later):
       1. `"ความเงียบเริ่มกดทับเข้ามา..."`
       2. `"บางอย่างกำลังตอบสนองต่อสิ่งที่คุณเพิ่งทำ..."`
       3. `"รอฟังสิ่งที่กำลังจะเกิดขึ้น..."`
     - **In Co-op:** Displays each player's submitted action right underneath (`นัท: "ล็อกประตู" · พิม: "ถามความจริง"`) so everyone sees their inputs were received and acts as the **Action Reveal** beat before the AI outcome plays.

### 2. Menu Ambience + VHS UI Clicks (`StartScreen.tsx` + `soundscape.ts`)
- Add `playUiClick(type: 'hover' | 'select' | 'back')` (soft procedural tape-deck mechanical click) and `startMenuAmbience()` / `stopMenuAmbience()` (low-level night rain/hum at 35% of in-game volume) in `src/lib/audio/soundscape.ts`.
- Auto-unlock on the user's first pointer/key interaction on `StartScreen` (browser autoplay safe), with a compact mute/ambience toggle button in the top HUD bar and persistence in `src/lib/storage/options.ts` (`menuAmbience: boolean`).
- Play subtle `select` / `back` clicks when navigating `Episodes`, `Mode`, `Options`, `Credits`.

### 3. Tactile Horror Feedback — Screen Shake, Glitch Flash & Haptics
- Add `@keyframes ivoice-shake` (180ms subtle 3px micro-shake) and `@keyframes ivoice-glitch-flash` (120ms single horizontal VHS tear flash) in `src/app/globals.css`, strictly disabled under `prefers-reduced-motion` or when `options.vhsEffects === false`.
- Trigger automatically inside `GameStage.tsx` and `MultiplayerStage.tsx` when:
  - A high-impact `seg.sfx` fires (`power_out`, `knock`, `heartbeat_spike`, `brakes_screech`, `whisper_sting`, `door_lock`)
  - Or `seg.mood === 'panic'`
- Fire subtle mobile haptics via `navigator.vibrate?.([50, 35, 90])` (graceful no-op on desktop/iOS).

### 4. Typewriter-Synced Subtitles (`TypewriterSubtitle.tsx`)
- **New Component:** `src/components/TypewriterSubtitle.tsx`
- **Behavior:**
  - Reveals `activeSegment.text` smoothly word-by-word (using `Intl.Segmenter('th', { granularity: 'word' })` so Thai syllables never break awkwardly mid-word!) paced to estimated speech duration (`~65ms` per char, adjustable by `mood`).
  - Instantly reveals 100% of the text when the player clicks **Skip**, when audio finishes, or when `prefers-reduced-motion` is enabled.
  - Subtle mood tint on the speaker label (`panic` → crimson, `whisper` → zinc-400 italic, `revelation` → amber-400).

### 5. Walkie-Talkie / Tape Hold-to-Talk Mic Feel (`soundscape.ts` + `GameStage.tsx` + `MultiplayerStage.tsx`)
- Add `playMicClick(state: 'open' | 'close')` in `src/lib/audio/soundscape.ts` — crisp 40ms walkie-talkie squelch/relay click when pressing and releasing the mic button (or Spacebar PTT).
- Display a live blinking `● REC` badge next to the waveform while `isListening === true`.

### 6. Co-op Paranoia & Drama Mechanics (`director.ts` + `room-store.ts` + `MultiplayerStage.tsx`)
- **Action Reveal Beat:** When a turn resolves in Co-op, `TapeProcessingOverlay` / stage header highlights every player's submitted action for that turn (`นัท: ล็อกประตู · พิม: ทุบวิทยุ`) right before/as the outcome plays so friends react to each other's choices.
- **Secret Whisper (Private Clue for 1 Player):**
  - Add optional `secretWhisper?: { targetPlayerName: string; text: string }` to `GameMasterOutputSchema` in `src/lib/ai/director.ts` (enabled ONLY in Co-op turns `>= 2` and used sparingly, ~1–2 times per episode, especially great for Psychological/Mystery!).
  - Store `secretWhisper` on `MultiplayerRoom` in `src/lib/multiplayer/room-store.ts`.
  - In `toPublicView(room, viewerPlayerId)`, **ONLY include `selfSecretWhisper: string | null`** for the targeted player (`self.name === room.secretWhisper.targetPlayerName`) — other players' API responses receive `null` so nobody can peek in DevTools!
  - Render a quiet, eerie `"เสียงกระซิบถึงคุณคนเดียว"` border-left crimson whisper card in `MultiplayerStage.tsx` with a whisper chime.

### 7. End-of-Episode "Case Tape Summary" Card (`CaseTapeSummary.tsx`)
- **New Component:** `src/components/CaseTapeSummary.tsx`
- Replaces the plain text ending block in both `GameStage.tsx` and `MultiplayerStage.tsx`.
- Styled like a **VHS Evidence Tape / Case File** (`border border-border bg-card` with crisp 1px dividers, monospace tape ID, `REC END · 00:00`):
  - Episode title + Ending title & summary
  - Compact 3-stat strip: **เวลาจบ**, **เบาะแสที่พบ (`X` ชิ้น)**, **ความตึงเครียดสูงสุด (`peakTension%`)**
  - In Co-op: **รายชื่อผู้ร่วมเหตุการณ์** (`players`)
  - Clean footer credit (`PROJECT IVOICE · HAMSTER HUB`) so screenshots look share-ready out of the box
  - Keeps existing Copy Share, Play Again / Rematch, and Back to Menu buttons.

---

## File Breakdown

### New Files
- `src/components/TurnProcessingBeat.tsx` — Universal story-agnostic live processing state (sweeping hairline + live counter + Co-op action reveal)
- `src/components/TypewriterSubtitle.tsx` — Thai word-segmented progressive subtitle reveal
- `src/components/CaseTapeSummary.tsx` — VHS Case File ending summary card (Solo + Co-op)

### Modified Files
- `src/app/globals.css` — Add `ivoice-shake` and `ivoice-glitch-flash` keyframes (with `prefers-reduced-motion` guard)
- `src/lib/storage/options.ts` — Add `menuAmbience: boolean` (default `true`)
- `src/lib/audio/soundscape.ts` — Add `playUiClick`, `playMicClick`, `startMenuAmbience`, `stopMenuAmbience`
- `src/lib/ai/director.ts` — Add optional `secretWhisper` schema & prompt rule for Co-op (`playerNames.length > 1`)
- `src/lib/multiplayer/types.ts` & `src/lib/multiplayer/room-store.ts` — Track `secretWhisper` + `peakTension` on room, expose `selfSecretWhisper` privately per player in `toPublicView`
- `src/components/WaveformVisualizer.tsx` — Add `isProcessing?: boolean` prop for live low-amplitude signal wave during AI resolution
- `src/components/StartScreen.tsx` — Wire menu ambience toggle + VHS UI clicks
- `src/components/GameStage.tsx` — Wire `TurnProcessingBeat`, `TypewriterSubtitle`, `CaseTapeSummary`, screen-shake/glitch/haptics, `playMicClick`, `peakTension`
- `src/components/MultiplayerStage.tsx` — Wire `TurnProcessingBeat` (with Co-op action reveal), `TypewriterSubtitle`, `CaseTapeSummary`, `selfSecretWhisper` private card, screen-shake/glitch/haptics, `playMicClick`

---

## Execution Order (Milestones)

- [x] **Step 1 (Audio & CSS Foundations):** `globals.css` keyframes, `options.ts` (`menuAmbience`), `soundscape.ts` (`playUiClick`, `playMicClick`, `startMenuAmbience`/`stopMenuAmbience`)
- [x] **Step 2 (Core Game-Feel Components):** `TurnProcessingBeat.tsx`, `TypewriterSubtitle.tsx`, `CaseTapeSummary.tsx`, `WaveformVisualizer.tsx` (`isProcessing`)
- [x] **Step 3 (Co-op Paranoia Backend):** `secretWhisper` + `peakTension` in `director.ts`, `multiplayer/types.ts`, `multiplayer/room-store.ts`
- [x] **Step 4 (Wire into UI Stages):** `StartScreen.tsx`, `GameStage.tsx`, `MultiplayerStage.tsx`
- [x] **Step 5 (Verification):** `npx tsc --noEmit`, `npm run lint`, `npm run test:story`, `npm run build`, and visual/audio check on `localhost:3000`
