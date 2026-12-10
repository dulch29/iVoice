# iVoice Gameplay Overhaul — Design Specification

**Date:** 2026-12-11  
**Scope:** Two-Frame Narrative Engine, Smarter AI Director & Action Fidelity, Non-Spoiler Best/Mid/Worst Choices, Voice-to-Action Stability, Gamified Inventory HUD, and Custom Episode Studio (Solo + Co-op)

---

## 1. Intent & Player Feedback Addressed

This overhaul directly resolves five player-experience bottlenecks identified in playtesting:

1. **Out-of-the-box play feels flat ("เล่นนอกกรอบแล้วงอมๆ")** — Players who break containment (e.g., smashing a window to flee ghost Prae) were pulled back into rigid 5-Beat room pacing or blocked by hardcoded ending whitelists.
2. **AI reasoning and routing feel too rigid** — Model thinking was disabled (`MINIMAL` / `0`), and there was no structured GM planning step before generating narration.
3. **Choices spoil answers and feel static** — Choices hinted too strongly at plot twists and did not dynamically refresh around the player's exact last input with varied risk/reward tiers.
4. **Voice-to-action drops short commands or softens intent** — Short Thai imperative verbs (e.g., `"ต่อย"`) were dropped on `onend`/PTT release before `isFinal` fired, and the AI occasionally hesitated instead of executing physical actions literally.
5. **Custom Mode is unreliable and lacks Co-op/builder UX** — `episode-generator.ts` lacked a sanitizer before Zod validation and had a tight 18s timeout, causing silent fallbacks to a generic template ("มิน/ก้อง").
6. **Inventory lacks tactile gamification** — Items were buried inside the Notes drawer as static badges rather than an interactive tactical HUD.

---

## 2. Game Design Theory & Balance Parameters (MDA / Flow Channel / Sinks & Faucets)

- **Two-Frame Risk-Reward (No Dominant Strategy):**
  - **`storyline` Frame:** Lower immediate lethality; unlocks **True Ending** and **Secret Ending** via investigation, clues, and trust.
  - **`diverged` Frame (Off-Script Survival / Chase):** Triggered when the player breaks containment or pivots radically off-script. Starts `escapeProgress` at `25–35%` (not an instant win), advances `+20..35%` per clever survival turn (boosted by tactical item use), and requires **2–3 smart survival turns** to reach `100%` for a dynamic **Good/Survival Escape Ending** (`custom_escape_good`). Threat escalates every turn (`tensionDelta: +12..20`); reckless mistakes or running out of time/resources result in a **Caught Bad Ending** (`custom_escape_bad`).
- **Flow Channel Choice Calibration (`best` / `mid` / `worst`):**
  - Every turn generates 3 neutral, non-spoiler choices anchored to `playerInput` and current world state:
    - `best`: Clever situational advantage (clues, progress, or leverage — never a free Turn-1 win).
    - `mid`: Pragmatic trade-off (gain safety/info at the cost of time, tension, or item durability).
    - `worst`: Plausible high-risk / panicked move under pressure that escalates threat or costs resources (fair deaths only — no random Turn-1 insta-kills).
  - Choices are **Fisher-Yates shuffled** and `scenarioTier` is **stripped server-side** before reaching the client.
- **Inventory Sinks & Faucets:**
  - **Faucets:** Discovering realistic scene objects (`addInventory`) with immediate consequence toast feedback.
  - **Sinks:** Using items (`use_item`) grants real tactical advantage (clue discovery, `escapeProgress` boost, threat delay) and consumes/depletes/breaks items (`removeInventory` or updated durability labels).

---

## 3. Architecture Summary

### 3.1 Core Data Contracts (`types.ts`, `story-schema.ts`, `state.ts`, `consequence-feed.ts`)
- `WorldState` adds optional `narrativeFrame?: 'storyline' | 'diverged'` and `offScript?: { situation, threatStatus, escapeProgress, stakes }`.
- `DirectorTurnResponse` and `GameState` add optional `endingOutcome?: 'good' | 'neutral' | 'bad'`.
- `consequence-feed.ts` surfaces frame transitions (`storyline` ↔ `diverged`) and `escapeProgress` milestones (+20%+).

### 3.2 Single-Call Structured GM Director (`src/lib/ai/director.ts`)
- Enables reasoning (`ThinkingLevel.LOW` for Gemini 3 / `thinkingBudget: 512` for Gemini 2.5).
- Adds internal `gmDecision` (`literalAction`, `actionCategory`, `frame`, `routeReason`, `outcomeTone`) at the top of `GameMasterOutputSchema`.
- Enforces **Literal Action Fidelity**: physical commands (`ต่อย`, `ทุบกระจก`, `วิ่งหนี`, `ใช้ของ`) execute immediately in the first narration segment rather than being softened into hesitation.
- Allows dynamic `custom_*` / `diverged_*` ending IDs in `diverged` frame and bypasses `prematureVictoryBlocked` for earned multi-turn escapes (`escapeProgress >= 100`, `turnCount >= 2`) or fatal `bad` outcomes.

### 3.3 Voice-to-Action Stability (`action-normalizer.ts`, `useVoiceInput.ts`, `GameStage.tsx`)
- `useVoiceInput` sets `maxAlternatives = 3`, tracks `latestInterimRef`, and commits normalized interim text on `onend`/PTT release if `isFinal` never fired (guarded against double-submission).
- `action-normalizer.ts` selects action-verb alternatives and conservatively normalizes standalone Thai ASR slips (e.g., `"ตอย"` → `"ต่อย"`).
- `GameStage` passes `pendingActionText` to `TurnProcessingBeat` for <100ms Action Echo confirmation.

### 3.4 Gamified Inventory HUD & Diverged Header (`StageActionBar.tsx`, `StageHeader.tsx`)
- `StageActionBar` renders a flat 1px-bordered Quick Inventory Strip (up to 6 visible tactical chips; tap to pre-fill `ใช้<item> ` and focus input; `+N` overflow opens Notes).
- `StageHeader` renders a crimson `นอกกรอบ · หนี X%` badge and 2px escape-progress bar when `narrativeFrame === 'diverged'`.

### 3.5 Custom Episode Studio + Co-op (`episode-generator.ts`, `CustomEpisodeStudio.tsx`, `StartScreen.tsx`, `MultiplayerLobby.tsx`)
- `episode-generator.ts` adds `sanitizeGeneratedBlueprint()`, bumps timeout to `35_000ms` with 1x automatic retry, supports structured `CustomEpisodeOptions` (theme, duration 10/15/20m, cast names, starting inventory, special rule), and returns explicit `mode` + `fallbackReason`.
- `CustomEpisodeStudio` provides a unified Builder + Preview Card (showing AI vs Demo Fallback status honestly) with Solo play and Co-op room launch, mounted in both `StartScreen` and `MultiplayerLobby`.
