# Paimon Companion, Dual Display Modes & Realtime Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a complete Full Vertical Slice for next week's AI Kickoff featuring the "ไพม่อน" AI companion narrator, switchable `audio-only` vs `visual-minimap` display modes, a single-call realtime `sceneMap` + `mapDelta` engine, and the playable Solo + Co-op showcase episode "บ้านร้างในป่ายาง" with 5 curated location artworks.

**Architecture:** Extend `WorldState` with an optional `sceneMap` graph (`nodes`, `edges`, `items`, `threatNodeId`, `scoutNodeId`) updated deterministically via `applyMapDelta()` from a single Gemini Director call (0 extra LLM calls). Persist `visualMode` in `GameOptions` (`localStorage`), render curated zone art + an interactive flat 1px-bordered SVG `MinimalMinimap` in `visual-minimap` mode (or hide both in `audio-only` mode), and synthesize 4 new forest/house SFX cues directly in Web Audio API.

**Tech Stack:** Next.js 16 (App Router, React 19, TypeScript), Tailwind CSS v4, Zod, Vitest, Testing Library, Web Audio API, Gemini AI SDK (`@google/genai`).

**Spec:** `docs/superpowers/specs/2026-12-13-paimon-realtime-map-design.md`

## Global Constraints

- **Single-Call Budget:** Zero extra LLM calls per turn — `mapDelta` MUST live inside the existing `GameMasterOutputSchema` call in `src/lib/ai/director.ts`.
- **Backwards Compatibility:** Existing episodes (`clubroom-404`, `highway-2am`, `apartment-904`, `vault-b2`, custom episodes) MUST continue to work without requiring `sceneMap` or `companionMode`.
- **High-Craft UI (Anti-Slop):** Flat 1px structural borders (`border-border`), monochromatic `bg-card`/`bg-background` surfaces, single brand accent color (`red-500`/`red-600`), strict 4px/8px Tailwind spacing, zero violet/rainbow gradients, zero heavy `backdrop-blur-xl` glassmorphism, Shadcn/UI primitives from `@/components/ui/*`.
- **Node Cap:** `sceneMap.nodes` MUST be capped at 16 nodes max so the SVG minimap stays legible.
- **Audio-Only Purity:** When `visualMode === 'audio-only'`, BOTH scene background artwork and `MinimalMinimap` MUST be hidden/unmounted.

## Review Focus

- **Malformed or unknown `mapDelta` references:** AI emits a `moveToNodeId`, `threatNodeId`, or `scoutNodeId` that does not exist in `nodes` — `applyMapDelta` must ignore invalid IDs without crashing or dropping `currentNodeId`. *(Pinned in Task 1)*
- **Grid collision on AI-invented nodes:** AI discovers 4+ new off-script nodes from the same hub node — `placeNodeOnGrid` must assign unique `(gridX, gridY)` coordinates with zero overlap and respect the 16-node cap. *(Pinned in Task 1)*
- **Inventory ↔ Map Item drift:** Player picks up an item via `worldStateUpdate.addInventory` without a matching `mapDelta.upsertItems` (or vice versa) — reducer must keep `worldState.inventory` and `sceneMap.items` (`carried`/`used`) synchronized. *(Pinned in Task 1)*
- **Offline / Demo fallback playability:** When Gemini API keys are missing or rate-limited during the AI Kickoff demo, `rubber-plantation` demo fallback must still produce Paimon-voiced segments and valid `mapDelta` progression. *(Pinned in Task 3)*
- **Mobile minimap crowding & visualMode toggle persistence:** Switching `visualMode` mid-game must immediately hide/show both background image and minimap and persist across reloads without resetting active audio. *(Pinned in Task 5 & Task 6)*

---

### Task 1: Core Types, Zod Schemas, Scene Map Reducer & Consequence Diff

**Files:**
- Modify: `src/stories/types.ts`
- Modify: `src/lib/ai/story-schema.ts`
- Create: `src/lib/story/scene-map.ts`
- Modify: `src/stories/state.ts`
- Modify: `src/lib/story/consequence-feed.ts`
- Test: `src/lib/story/__tests__/scene-map.test.ts`

**Interfaces:**
- Produces in `src/stories/types.ts`: `CompanionConfig`, `MapNodeKind`, `MapNodeStatus`, `MapItemStatus`, `SceneMapNode`, `SceneMapEdge`, `SceneMapItem`, `SceneMapState`, `SceneMapDelta`; adds `'water_splash' | 'bats_flutter' | 'wood_creak' | 'jungle_wind'` to `SfxCue`; adds `'forest'` to `AmbientProfile`; adds `sceneMap?: SceneMapState` to `WorldState`; adds `companionMode?: CompanionConfig` and `locationImages?: Record<string, string>` to `StoryBlueprint`.
- Produces in `src/lib/ai/story-schema.ts`: `SceneMapNodeSchema`, `SceneMapEdgeSchema`, `SceneMapItemSchema`, `SceneMapStateSchema`, `SceneMapDeltaSchema`, `CompanionConfigSchema`; updates `SfxCueSchema`, `AmbientProfileSchema`, `WorldStateSchema`, `StoryBlueprintSchema`.
- Produces in `src/lib/story/scene-map.ts`:
  - `MAX_SCENE_MAP_NODES = 16`
  - `cloneSceneMap(map: SceneMapState): SceneMapState`
  - `placeNodeOnGrid(existingNodes: SceneMapNode[], anchorNode?: SceneMapNode): { gridX: number; gridY: number }`
  - `applyMapDelta(prev: SceneMapState | undefined, delta: SceneMapDelta | undefined, opts?: { inventory?: string[]; prevInventory?: string[] }): { sceneMap: SceneMapState | undefined; inventory: string[] }`
  - `getAdjacentNodes(map: SceneMapState, nodeId?: string): SceneMapNode[]`
  - `getSpottedItemsAtNode(map: SceneMapState, nodeId?: string): SceneMapItem[]`

- [ ] **Step 1: Write the failing unit tests in `src/lib/story/__tests__/scene-map.test.ts`**
  - Test `applyMapDelta` discovers new nodes with collision-free `gridX`/`gridY` when 5 nodes branch from the same hub.
  - Test `applyMapDelta` enforces `MAX_SCENE_MAP_NODES` (16) cap.
  - Test `applyMapDelta` moves `currentNodeId`, promotes node status to `'visited'`, and auto-connects an edge if missing.
  - Test `applyMapDelta` ignores unknown `moveToNodeId`, `threatNodeId`, and `scoutNodeId` without corrupting state.
  - Test bidirectional inventory sync: `upsertItems` with `status: 'carried'` adds to `inventory`; `status: 'used'` removes from `inventory`; external `inventory` additions promote matching `spotted` map items to `carried`.
  - Test `diffTurnConsequences` surfaces newly discovered map node and spotted item notices.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run src/lib/story/__tests__/scene-map.test.ts`
  - Expected: FAIL (module `../scene-map` not found).

- [ ] **Step 3: Extend `src/stories/types.ts` and `src/lib/ai/story-schema.ts`**
  - Add the types and Zod schemas listed in Interfaces above.

- [ ] **Step 4: Implement `src/lib/story/scene-map.ts`, update `src/stories/state.ts` (deep-clone `sceneMap` in `createGameState` and `applyTurnToGameState`), and update `src/lib/story/consequence-feed.ts`**
  - Implement `placeNodeOnGrid` using spiral/ring neighbor search `(0,-1), (1,0), (-1,0), (0,1), (1,-1), (-1,-1), (1,1), (-1,1)` expanding outward by ring radius until an unoccupied cell is found.
  - Implement `applyMapDelta` with full sanitization and inventory sync.
  - In `consequence-feed.ts`, emit concise Thai notices for newly discovered node (`พื้นที่ใหม่: <label>`) and newly spotted item (`พบไอเท็ม: <name>`).

- [ ] **Step 5: Run tests to verify they pass**
  - Run: `npx vitest run src/lib/story/__tests__/scene-map.test.ts src/lib/story/__tests__/consequence-feed.test.ts`
  - Expected: PASS (all tests green).

- [ ] **Step 6: Commit**
  - `git add src/stories/types.ts src/lib/ai/story-schema.ts src/lib/story/scene-map.ts src/stories/state.ts src/lib/story/consequence-feed.ts src/lib/story/__tests__/scene-map.test.ts`
  - `git commit -m "feat(map): add realtime sceneMap types, Zod schemas, and collision-free mapDelta reducer"`

---

### Task 2: Forest Ambience & Synthesized SFX Cues in Web Audio Engine

**Files:**
- Modify: `src/lib/audio/soundscape.ts`

**Interfaces:**
- Consumes: `SfxCue` (`'water_splash' | 'bats_flutter' | 'wood_creak' | 'jungle_wind'`) and `AmbientProfile` (`'forest'`) from `src/stories/types.ts`.
- Produces: Synthesized Web Audio handlers in `HorrorAudioEngine` for all 4 new SFX cues + nocturnal rubber-plantation `'forest'` ambient profile.

- [ ] **Step 1: Add gain scales and synthesized SFX cases in `src/lib/audio/soundscape.ts`**
  - Add `water_splash`, `bats_flutter`, `wood_creak`, `jungle_wind` to `SFX_GAIN_SCALE`.
  - Add synthesis cases inside `playSfx`:
    - `water_splash`: low-end thump oscillator + bandpass-filtered noise burst sweeping 1200Hz → 260Hz.
    - `bats_flutter`: 4–5 rapid staggered high-frequency sine chirps (2.2kHz–3.8kHz) + short flutter noise pulses.
    - `wood_creak`: dual detuned sawtooth/triangle oscillators with slow pitch bend through a resonant bandpass filter (320Hz–680Hz).
    - `jungle_wind`: slow pink/white noise swell through a sweeping lowpass filter (180Hz → 620Hz → 200Hz).
  - Add `'forest'` branch to ambient profile setup (soft nocturnal breeze + gentle low cricket-like high-frequency shimmer bed).

- [ ] **Step 2: Run typecheck & existing audio/unit tests**
  - Run: `npx tsc --noEmit`
  - Expected: Exit 0 (no TypeScript errors).

- [ ] **Step 3: Commit**
  - `git add src/lib/audio/soundscape.ts`
  - `git commit -m "feat(audio): add forest ambience and synthesized water, bats, wood creak, and wind SFX"`

---

### Task 3: Single-Call Paimon Companion AI Director & `mapDelta` Integration

**Files:**
- Modify: `src/lib/ai/director.ts`
- Modify: `src/lib/ai/__tests__/director.test.ts`

**Interfaces:**
- Consumes: `SceneMapDeltaSchema`, `applyMapDelta`, `StoryBlueprint.companionMode`, `WorldState.sceneMap`.
- Produces: Updated `GameMasterOutputSchema` (with optional `mapDelta`), Paimon companion prompt section when `blueprint.companionMode?.enabled`, `mapDelta` application into returned `DirectorTurnResponse.worldState.sceneMap` + synchronized `inventory`, and Paimon + `mapDelta` demo fallback for `rubber-plantation`.

- [ ] **Step 1: Write failing tests in `src/lib/ai/__tests__/director.test.ts`**
  - Test that when `blueprint.companionMode?.enabled` is true, the system prompt instructs the AI to voice `narrator` as `ไพม่อน` (eye-witness companion, playful banter, proactive scouting, inventory-gated encounters).
  - Test that a mocked Gemini response containing `mapDelta` (`discoverNodes`, `moveToNodeId`, `upsertItems`, `scoutNodeId`, `threatNodeId`) updates `turn.worldState.sceneMap` and syncs `carried` items into `turn.worldState.inventory`.
  - Test that demo fallback mode for `rubber-plantation` returns Paimon-voiced narration and progresses `sceneMap` validly without crashing.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run src/lib/ai/__tests__/director.test.ts`
  - Expected: FAIL on new Paimon / `mapDelta` assertions.

- [ ] **Step 3: Implement Paimon prompt block, `mapDelta` schema & reducer wiring, and `rubber-plantation` demo fallback in `src/lib/ai/director.ts`**
  - Add `mapDelta: SceneMapDeltaSchema.optional()` to `GameMasterOutputSchema`.
  - Serialize current `worldState.sceneMap` summary (current node, visited/discovered/hinted nodes, spotted/carried items, threat/scout nodes) into the user prompt so Gemini has complete spatial awareness.
  - Inject the `COMPANION MODE ("ไพม่อน")` prompt rules when `blueprint.companionMode?.enabled` is true.
  - Apply `applyMapDelta` right after `worldStateUpdate` is merged so `worldState.sceneMap` and `worldState.inventory` stay in sync.
  - Add a clean deterministic demo fallback branch for `rubber-plantation` (advancing `canal_boat` → `riverbank` → `house_front` → `floor1_shrine` → `floor2_widow` with Paimon banter and item spotting).

- [ ] **Step 4: Run tests to verify they pass**
  - Run: `npx vitest run src/lib/ai/__tests__/director.test.ts`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - `git add src/lib/ai/director.ts src/lib/ai/__tests__/director.test.ts`
  - `git commit -m "feat(ai): add Paimon companion persona and single-call mapDelta director integration"`

---

### Task 4: Curated Location Artwork & Showcase Episode "บ้านร้างในป่ายาง"

**Files:**
- Create: `public/images/rubber-house/canal-boat.jpg`
- Create: `public/images/rubber-house/riverbank.jpg`
- Create: `public/images/rubber-house/house-front.jpg`
- Create: `public/images/rubber-house/floor1-shrine.jpg`
- Create: `public/images/rubber-house/floor2-widow.jpg`
- Create: `src/stories/rubber-plantation.ts`
- Modify: `src/stories/registry.ts`
- Modify: `src/stories/__tests__/registry.test.ts` (or create if absent)

**Interfaces:**
- Produces: `RUBBER_PLANTATION_BLUEPRINT` (`id: 'rubber-plantation'`) exported from `src/stories/rubber-plantation.ts` and registered first in `STORIES` in `src/stories/registry.ts`, plus `getSceneBackgroundImage(story, sceneMap)` helper in `src/stories/registry.ts`.

- [ ] **Step 1: Generate 5 cohesive atmospheric Thai horror/adventure location artworks**
  - Generate and save to `public/images/rubber-house/`:
    1. `canal-boat.jpg` — Moonlit dark canal in a Thai rubber plantation, wooden rowboat in mist, eerie dark ripple beneath the water.
    2. `riverbank.jpg` — Muddy riverbank entering dense rows of dark Thai rubber trees at night, faint beam of light, misty gloom.
    3. `house-front.jpg` — Weathered 2-story traditional Thai wooden house deep in a rubber plantation at night, ajar wooden door, bats fluttering in mist.
    4. `floor1-shrine.jpg` — Dim abandoned wooden house interior 1st floor, old bamboo cot, dusty Thai spirit shrine with a glowing weathered yellow talisman (`แผ่นยันต์`).
    5. `floor2-widow.jpg` — Narrow creaking wooden 2nd-floor hallway, moonlight slanting through broken shutters, eerie silhouette of a long-haired widow ghost.

- [ ] **Step 2: Write `src/stories/rubber-plantation.ts` and register in `src/stories/registry.ts`**
  - Configure `companionMode` for `ไพม่อน`, `ambience: 'forest'`, `locationImages` mapping all 5 keys, `initialWorldState.sceneMap` starting at `canal_boat` (visited) with `riverbank` (hinted) and `ไฟฉายกันน้ำ` spotted, 5 structured beats, 4 endings (`banish_widow_true`, `escape_rubber_grove`, `trapped_until_dawn`, `claimed_by_widow`), and a vivid Paimon opening turn (`water_splash` + boat capsize!).
  - Register `RUBBER_PLANTATION_BLUEPRINT` as the first entry in `STORIES` (and add `getSceneBackgroundImage(story, sceneMap)` returning `story.locationImages?.[currentNode.imageKey] ?? getStoryBackgroundImage(story)`).
  - Validate `RUBBER_PLANTATION_BLUEPRINT` against `StoryBlueprintSchema.parse()` in tests.

- [ ] **Step 3: Run blueprint & story tests**
  - Run: `npx vitest run src/stories/`
  - Expected: PASS (blueprint passes strict Zod schema validation and `getSceneBackgroundImage` resolves per-node art + fallback).

- [ ] **Step 4: Commit**
  - `git add public/images/rubber-house/ src/stories/rubber-plantation.ts src/stories/registry.ts`
  - `git commit -m "feat(story): add rubber-plantation showcase episode with Paimon companion and 5 curated zone artworks"`

---

### Task 5: Dual Display Mode Preference, `MinimalMinimap` Component & `StageHeader` Toggle

**Files:**
- Modify: `src/lib/storage/options.ts`
- Create: `src/components/stage/MinimalMinimap.tsx`
- Modify: `src/components/stage/StageHeader.tsx`
- Test: `src/components/__tests__/minimap.test.tsx`

**Interfaces:**
- Produces in `src/lib/storage/options.ts`: `VisualMode = 'audio-only' | 'visual-minimap'`; adds `visualMode: VisualMode` (default `'visual-minimap'`) to `GameOptions`.
- Produces in `src/components/stage/MinimalMinimap.tsx`:
  - `MinimalMinimapProps`: `{ sceneMap: SceneMapState; companionName?: string; onSelectNode?: (node: SceneMapNode) => void; onSelectItem?: (item: SceneMapItem) => void; disabled?: boolean }`
  - Flat 1px-bordered (`bg-card/95 border border-border rounded-lg`) collapsible HUD widget with clean monochrome SVG graph (solid visited, dashed hinted/discovered, `red-500` current pulse, destructive threat badge, Paimon scout badge, clickable adjacent nodes & spotted item chips).
- Produces in `src/components/stage/StageHeader.tsx`: Optional `visualMode?: VisualMode` and `onToggleVisualMode?: () => void` props rendering a clean 1-tap toggle button (`เสียงล้วน` / `ภาพ+แมพ`).

- [ ] **Step 1: Write failing tests in `src/components/__tests__/minimap.test.tsx`**
  - Test `MinimalMinimap` renders current node, visited/hinted nodes, Paimon `scoutNote`, and spotted item chips.
  - Test clicking an adjacent discovered node calls `onSelectNode(node)` and clicking a spotted item calls `onSelectItem(item)`.
  - Test collapse/expand toggle button works with accessible `aria-expanded`.
  - Test `StageHeader` renders the visual mode toggle and calls `onToggleVisualMode` on click.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run src/components/__tests__/minimap.test.tsx`
  - Expected: FAIL (`MinimalMinimap` not found).

- [ ] **Step 3: Implement `visualMode` in `src/lib/storage/options.ts`, create `src/components/stage/MinimalMinimap.tsx`, and add toggle to `src/components/stage/StageHeader.tsx`**
  - Follow all Anti-Slop UI rules (no gradients, no glassmorphism, 1px borders, 4px/8px spacing, Shadcn `Button`/`Badge`, full keyboard/ARIA support).

- [ ] **Step 4: Run tests to verify they pass**
  - Run: `npx vitest run src/components/__tests__/minimap.test.tsx src/components/__tests__/stages.test.tsx`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - `git add src/lib/storage/options.ts src/components/stage/MinimalMinimap.tsx src/components/stage/StageHeader.tsx src/components/__tests__/minimap.test.tsx`
  - `git commit -m "feat(ui): add dual visualMode preference, interactive MinimalMinimap, and StageHeader toggle"`

---

### Task 6: Wire Dual Display Modes & Interactive Minimap into Solo, Co-op, StartScreen & Lobby

**Files:**
- Modify: `src/components/GameStage.tsx`
- Modify: `src/components/MultiplayerStage.tsx`
- Modify: `src/components/StartScreen.tsx`
- Modify: `src/components/MultiplayerLobby.tsx`
- Modify: `src/components/__tests__/stages.test.tsx`

**Interfaces:**
- Consumes: `VisualMode`, `useGameOptions`, `updateGameOptions`, `MinimalMinimap`, `getSceneBackgroundImage`, `StageHeader.visualMode` / `onToggleVisualMode`.
- Produces: Complete end-to-end UX where:
  - Users can pick `เสียงล้วน` (`audio-only`) or `ภาพ + แผนที่` (`visual-minimap`) on `StartScreen` and `MultiplayerLobby` AND toggle anytime in `StageHeader`.
  - In `audio-only` mode, both Solo (`GameStage`) and Co-op (`MultiplayerStage`) render a pure dark stage (`bg-background`) with NO background image and NO minimap.
  - In `visual-minimap` mode, both Solo and Co-op crossfade the active location image (`getSceneBackgroundImage(blueprint, gameState.worldState.sceneMap)`) and display `MinimalMinimap` wired to pre-fill `"เดินไปที่<label>"` / `"เก็บ<item>"` in the action input.

- [ ] **Step 1: Add stage tests in `src/components/__tests__/stages.test.tsx`**
  - Verify `audio-only` hides scene artwork and minimap, while `visual-minimap` displays both.

- [ ] **Step 2: Wire `visualMode`, `getSceneBackgroundImage`, and `MinimalMinimap` into `GameStage.tsx` and `MultiplayerStage.tsx`**
  - Pass `visualMode={gameOptions.visualMode}` and `onToggleVisualMode` to `StageHeader`.
  - Conditionally render background scene image + `MinimalMinimap` only when `gameOptions.visualMode === 'visual-minimap'`.
  - Wire `onSelectNode` → pre-fill `"เดินไปที่${node.label}"` and `onSelectItem` → pre-fill `"เก็บ${item.name}"`.

- [ ] **Step 3: Add clean `VisualMode` segmented selector to `StartScreen.tsx` and `MultiplayerLobby.tsx`**
  - Place a compact 1px-bordered 2-button toggle (`เสียงล้วน` / `ภาพ + แผนที่`) near the mode/launch controls so players can choose before entering a session.

- [ ] **Step 4: Run tests**
  - Run: `npx vitest run src/components/__tests__/`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - `git add src/components/GameStage.tsx src/components/MultiplayerStage.tsx src/components/StartScreen.tsx src/components/MultiplayerLobby.tsx src/components/__tests__/stages.test.tsx`
  - `git commit -m "feat(stage): wire dual visual modes and interactive minimap across Solo, Co-op, and lobbies"`

---

### Task 7: Full Test Suite, Production Build & Live Localhost Verification

**Files:**
- Verify all modified/created files across the repo.

- [ ] **Step 1: Run full unit tests, lint, and production build**
  - Run: `npm test`
  - Run: `npm run lint`
  - Run: `npm run build`
  - Expected: All pass with 0 errors.

- [ ] **Step 2: Live localhost verification**
  - Start dev server and inspect **"บ้านร้างในป่ายาง"** in a real browser:
    - Verify `StartScreen` shows "บ้านร้างในป่ายาง" and the `เสียงล้วน` / `ภาพ + แผนที่` toggle.
    - Verify `visual-minimap` shows curated `canal-boat.jpg` art + `MinimalMinimap` + Paimon opening turn.
    - Verify toggling to `audio-only` hides both background art and minimap cleanly.
    - Verify clicking a minimap node/item pre-fills the action bar and submitting a turn updates the map and scene art.
