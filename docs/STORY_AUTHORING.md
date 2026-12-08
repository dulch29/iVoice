# Story Authoring Guide (10-Minute Episode Template)

> Before designing a new episode, read the narrative & bounded-sandbox rules in [STORY_DESIGN_RULES.md](./STORY_DESIGN_RULES.md) (shared by both authors and the AI Game Master).

Project iVoice uses self-contained `StoryBlueprint` cartridges in `src/stories/` registered via `src/stories/registry.ts`. You can author and ship a new episode without touching any AI or API code.

## 1. Create `src/stories/<your-story-id>.ts`

Every episode exports a `StoryBlueprint` (`src/stories/types.ts`) with 6 key parts:

1. **Metadata & Story Design Contract (`id`, `title`, `subtitle`, `theme`, `goal`, `deadline`, `containment`, `specialRules`, `keyClues`, `setting`, `premise`, `ambience`)**
   - `theme`: `'classic-horror' | 'psychological-horror' | 'mystery'` (aligned with [STORY_DESIGN_RULES.md](./STORY_DESIGN_RULES.md)).
   - `goal` & `deadline`: Clear primary objective understood from Turn 1 + 15-minute countdown framing.
   - `containment` & `specialRules`: Why the player cannot casually walk out, plus "Yes, And — With Cost" rules for risky actions.
   - `keyClues`: 3–4 canonical clues discoverable via investigation or questioning.
   - `ambience`: `'room'` (rain + drone) or `'car'` (highway rain + cabin ambience).
2. **`truthSheet` (The Canonical Facts)**
   - Write 5–8 numbered facts that Gemini (`director.ts`) must never contradict: culprit/cause, character secrets, containment, key objects, and locations.
3. **`cast` (`narrator | mint | knight | tape`)**
   - Keep the 4 role IDs (`narrator`, `mint`, `knight`, `tape`), and customize each character's `name`, `gender` (`'male' | 'female'`), `role`, `voiceName` (Gemini TTS voice such as `'Charon'`, `'Aoede'`, `'Fenrir'`, `'Kore'`), and `voiceDescription`.
4. **`initialWorldState`**
   - Set `location`, `locationLabel`, `tapeState`, `doorState`, `lightsOn`, `mintStatus`, `knightStatus`, `inventory`, `activeThreads`, and `minutesLeft` (typically `15`).
5. **`beats` & `endings`**
   - Define 5 `beats` with `clockTime` milestones (e.g. `02:00` → `02:15`).
   - Define 4–5 `endings` with unique `id`, `title`, and `conditionSummary`.
6. **`openingTurn`**
   - Set `clockTime`, `currentBeat: 1`, `segments` (2–4 short Thai radio-drama lines), and 3 `choices`.
   - Separate `text` (clean subtitle) from `spokenText` (inline ElevenLabs `eleven_v3` tags like `[whispers]`, `[nervous]`, `[gasps]`, `[sighs]`, `[pauses]`, `...`). Never use SSML `<break>` tags.

## 2. Register in `src/stories/registry.ts`

```ts
import { YOUR_BLUEPRINT } from './your-story';

export const STORIES: Record<string, StoryBlueprint> = {
  [CLUBROOM_404_BLUEPRINT.id]: CLUBROOM_404_BLUEPRINT,
  [HIGHWAY_2AM_BLUEPRINT.id]: HIGHWAY_2AM_BLUEPRINT,
  [YOUR_BLUEPRINT.id]: YOUR_BLUEPRINT,
};
```

Once registered, `StorySelector`, `director.ts`, `tts.ts`, and `/api/story/turn` automatically pick up the new episode, its clock progression, and its cast voices.

## 3. Optional: Add Custom SFX

Add new `SfxCue` names to `src/stories/types.ts` and `src/lib/ai/story-schema.ts`, register their prompts in `scripts/generate-sfx.mjs`, run `npm run generate:sfx`, and map the URLs in `src/lib/audio/soundscape.ts`.

## 4. Verify Before Pushing

```bash
npm run test:story
npx tsc --noEmit
npm run lint
npm run build
```
