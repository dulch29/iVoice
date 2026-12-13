# iVoice — Paimon Companion, Dual Display Modes & Realtime Map/Item/Scenario Engine

**Date:** 2026-12-13  
**Milestone:** AI Kickoff Showcase (Next Week)  
**Scope:** Full Vertical Slice — Paimon Companion AI, Dual Display Modes (`audio-only` vs `visual-minimap`), Single-Call Realtime Map/Item/Scenario Graph (`sceneMap` + `mapDelta`), and Starter Showcase Episode **"บ้านร้างในป่ายาง"** (Solo + Co-op)

---

## 1. Intent & Context

From the 2026-12-13 morning brief and live Discord playtest, iVoice is evolving from a pure audio drama into a **playful, reactive tabletop-like AI storytelling game** ready to playtest live at next week's **AI Kickoff**:

1. **AI as an Eye-Witness Companion ("ไพม่อน"):** Instead of a distant third-person narrator, the AI acts as a lively, witty, slightly jumpy floating companion right beside the players—describing what is happening directly in front of them, reacting to jokes/banter/panic, flying ahead to scout clues, triggering environmental SFX, and nudging decisions when players stall.
2. **Two Play Modes (Switchable Anytime):**
   - **Audio-Only Mode (`audio-only`):** Pure imagination, zero scene art, zero minimap—only waveform, audio, subtitles, and voice/choice controls.
   - **Visual + Minimal Minimap Mode (`visual-minimap`):** Curated location scene art (0ms crossfade per zone) paired with a compact, interactive SVG Minimal Minimap showing explored/hinted areas, spotted items, player position, threat location, and Paimon's scout indicator.
3. **Realtime Dynamic Item / Map / Scenario Graph:** Locations, connections, scattered items, and encounters reveal or spawn dynamically in real time based on player decisions, with **Inventory-Gated Encounters** where earlier item pickups materially change combat/survival options.
4. **AI Kickoff Starter Showcase ("บ้านร้างในป่ายาง"):** A playable Solo + Co-op (2–4 players) episode inspired directly by the morning roleplay (dark canal boat → capsized boat → rubber plantation riverbank → abandoned 2-story house → 1st floor spirit shrine & talisman → 2nd floor widow ghost encounter), complete with 5 curated location artworks and realtime off-script expansion.

**Deferred (Out of Scope for This Vertical Slice):**
- Post-game shareable movie script / audio highlight reel export (Phase 2).
- Realtime per-turn AI image generation (architecture leaves `imageKey` / optional `imageUrl` hook ready for future extension, but this slice uses 0ms curated zone art).

---

## 2. Architecture & Data Contracts

### 2.1 Core Types (`src/stories/types.ts`, `src/lib/ai/story-schema.ts`)

#### Companion Configuration on `StoryBlueprint`
```ts
export interface CompanionConfig {
  enabled: boolean;
  name: string;           // e.g. "ไพม่อน"
  personality: string;    // e.g. lively, jumpy, playful, helpful scout
  speechStyle: string;    // e.g. natural Thai peer/mascot, reacts to banter
}
```
Added as optional `companionMode?: CompanionConfig` and optional `locationImages?: Record<string, string>` (mapping `imageKey` → `/images/...` path) on `StoryBlueprint`.

#### Realtime Scene Map (`SceneMapState`) on `WorldState`
```ts
export type MapNodeKind = 'outdoor' | 'room' | 'danger' | 'landmark';
export type MapNodeStatus = 'visited' | 'discovered' | 'hinted';
export type MapItemStatus = 'spotted' | 'carried' | 'used' | 'lost';

export interface SceneMapNode {
  id: string;
  label: string;
  kind: MapNodeKind;
  status: MapNodeStatus;
  gridX: number;          // integer grid coordinates (collision-free)
  gridY: number;
  imageKey?: string;      // resolves via blueprint.locationImages[imageKey]
  description?: string;
}

export interface SceneMapEdge {
  from: string;
  to: string;
  blocked?: boolean;
}

export interface SceneMapItem {
  id: string;
  name: string;
  nodeId: string;         // where it is spotted/located (or last seen)
  status: MapItemStatus;
  hint?: string;          // e.g. "แปะอยู่ตรงศาลเจ้าที่", "ใช้สะกดผีแม่ม่าย"
}

export interface SceneMapState {
  currentNodeId: string;
  nodes: SceneMapNode[];
  edges: SceneMapEdge[];
  items: SceneMapItem[];
  threatNodeId?: string;
  scoutNodeId?: string;
  scoutNote?: string;
}
```
Added as optional `sceneMap?: SceneMapState` on `WorldState` (fully backwards-compatible with existing episodes that do not define a map; episodes without `sceneMap` remain functional and can even bootstrap a minimal 1-node map if desired, while companion/map episodes start with an explicit `initialWorldState.sceneMap`).

#### New Atmospheric SFX Cues (`SfxCue`, `SfxCueSchema`, `src/lib/audio/soundscape.ts`)
Add 4 synthesized Web Audio cues (zero external file latency/dependencies):
- `water_splash` — filtered noise burst + low thump (boat impact / capsizing)
- `bats_flutter` — rapid high-pitched chirps + flutter noise bursts (door opening at abandoned house)
- `wood_creak` — resonant pitch-bent creak (old stairs / floorboards)
- `jungle_wind` — soft nocturnal wind swell (rubber plantation outdoor atmosphere)

And add `'forest'` to `AmbientProfile` (`'room' | 'car' | 'condo' | 'forest'`) for nocturnal rubber-plantation cricket/wind bed in `HorrorAudioEngine`.

---

### 2.2 Single-Call Director Integration & Map Reducer (`src/lib/story/scene-map.ts`, `src/lib/ai/director.ts`, `src/stories/state.ts`)

To preserve latency (0 extra LLM calls) and free-tier API budget, the existing single Gemini Director call outputs an optional `mapDelta` alongside `gmDecision`, `segments`, `choices`, and `worldState`:

```ts
export interface SceneMapDelta {
  moveToNodeId?: string;
  discoverNodes?: Array<{
    id: string;
    label: string;
    kind: MapNodeKind;
    status?: 'discovered' | 'hinted';
    connectFromNodeId?: string;
    imageKey?: string;
    description?: string;
  }>;
  blockEdge?: { from: string; to: string; blocked: boolean };
  upsertItems?: Array<{
    id: string;
    name: string;
    nodeId?: string;
    status: MapItemStatus;
    hint?: string;
  }>;
  threatNodeId?: string | null;
  scoutNodeId?: string | null;
  scoutNote?: string | null;
}
```

#### Pure Deterministic Reducer (`src/lib/story/scene-map.ts`)
`applyMapDelta(prev: SceneMapState | undefined, delta: SceneMapDelta | undefined, fallbackLocation?: { id: string; label: string }): SceneMapState | undefined`
- **Auto-Layout (Collision-Free Grid):** AI never supplies raw pixel/grid coordinates. When `discoverNodes` introduces a new node connected to `connectFromNodeId` (defaulting to `currentNodeId`), `placeNodeOnGrid()` chooses the nearest unoccupied `(gridX, gridY)` neighbor in deterministic priority order (North, East, West, South, then diagonals/ring expansion). Maximum cap: 16 nodes per session to keep the minimap legible.
- **Movement & Status Promotion:** When `moveToNodeId` targets an existing or newly discovered node, `currentNodeId` updates, that node's status promotes to `'visited'`, and an edge from the previous `currentNodeId` is ensured if missing.
- **Inventory Synchronization (`syncMapItemsWithInventory`):**
  - Any `mapDelta.upsertItems` with `status: 'carried'` automatically ensures the item name exists in `worldState.inventory`.
  - Any item with `status: 'used'` or `'lost'` removes it from `worldState.inventory`.
  - Conversely, if `worldStateUpdate.addInventory` / `removeInventory` modifies inventory without a matching `upsertItems`, the reducer reconciles `sceneMap.items` so the Quick Inventory Strip and Minimap stay 100% consistent.
- **Sanitization & Fault Tolerance:** Invalid/empty IDs, duplicate edges, or references to unknown `threatNodeId`/`scoutNodeId` are safely ignored rather than throwing or corrupting state.

#### Paimon Companion Prompting (`src/lib/ai/director.ts`)
When `blueprint.companionMode?.enabled` is true:
- Inject a dedicated **COMPANION PERSONA ("ไพม่อน")** block into the system prompt:
  - `narrator` segments ARE **ไพม่อน** speaking directly to the player(s) in first-person companion voice (not omniscient third-person prose).
  - Style: lively, expressive Thai, slightly panicky when ghosts appear, playful when players joke/troll (e.g., acknowledges jokes in-character then steers back to the scene), actively describes what is right in front of them.
  - **Proactive Scout Mechanic:** When entering a new zone or when tension/stalling occurs, Paimon can fly ahead to an adjacent `hinted`/`discovered` node (`scoutNodeId` + `scoutNote`) and report back with an actionable hint (e.g., spotting a talisman on the spirit shrine or hearing voices upstairs).
  - **Inventory-Gated Encounters:** When facing a threat/monster/ghost (e.g., ผีแม่ม่าย), the Director checks `worldState.inventory` and `sceneMap.items`. Carrying a relevant counter-item unlocks decisive counterplay; lacking it forces creative evasion, retreat, or frantic scavenging (never an unfair Turn-1 insta-kill).
  - **Consequence Feed Integration (`src/lib/story/consequence-feed.ts`):** Surface concise toasts when a new area is discovered (`พบพื้นที่ใหม่: ...`), an item is spotted on the map (`ไพม่อนเห็น: ...`), or a threat shifts.

---

### 3. Dual Display Modes & High-Craft Minimal Minimap UI

#### Display Mode Preference (`src/lib/storage/options.ts`)
Add `visualMode: 'audio-only' | 'visual-minimap'` to `GameOptions` (default `'visual-minimap'`, persisted in `localStorage`).
- **StartScreen & MultiplayerLobby:** Clean segmented toggle (`เสียงล้วน` / `ภาพ + แผนที่`) visible before launching Solo or Co-op.
- **StageHeader (`src/components/stage/StageHeader.tsx`):** Compact 1-tap toggle button allowing players to switch seamlessly between `audio-only` and `visual-minimap` mid-game without interrupting audio playback.

#### Mode Rendering Behavior (`src/components/GameStage.tsx`, `src/components/MultiplayerStage.tsx`)
1. **`audio-only` Mode:**
   - Pure monochromatic dark canvas (`bg-background`).
   - Background scene artwork and `MinimalMinimap` are **unmounted/hidden**.
   - Stage centers cleanly on `WaveformVisualizer`, active subtitle/Paimon speech, and `StageActionBar`.
2. **`visual-minimap` Mode:**
   - **Curated Location Scene Art:** Resolves active image via `blueprint.locationImages?.[currentNode.imageKey] ?? getStoryBackgroundImage(blueprint)`. Crossfades smoothly (`transition-opacity duration-300`) with a subtle dark scrim so subtitles and HUD keep high WCAG contrast.
   - **Minimal Minimap (`src/components/stage/MinimalMinimap.tsx`):**
     - Flat structural surface: `bg-card/95 border border-border rounded-lg` (zero heavy glassmorphism, zero rainbow/violet gradients, strict 4px/8px Tailwind spacing).
     - Collapsible header pill showing current location label + discovered count (defaults to compact expanded view on desktop `md:` and sleek collapsible strip on narrow mobile screens so it never crowds subtitles or action controls).
     - **SVG Node Graph:**
       - `visited` nodes: solid border & fill.
       - `discovered` / `hinted` nodes: dashed border (`stroke-dasharray`) representing Fog-of-War.
       - `currentNodeId`: single primary brand accent ring + subtle pulse.
       - `threatNodeId`: desaturated semantic `destructive` indicator.
       - `scoutNodeId`: subtle Paimon scout marker + short `scoutNote` caption.
       - `spotted` items: small tactical badge dot on their `nodeId`.
     - **Tactile Interaction:**
       - Clicking an adjacent `discovered`/`visited` node pre-fills `"เดินไปที่<label>"` in `StageActionBar` and focuses input (or submits if confirmed).
       - Clicking a `spotted` item chip below the SVG pre-fills `"เก็บ<item.name>"`.
     - **Co-op Sync:** `MultiplayerStage` reads `room.gameState.worldState.sceneMap` directly, so every player in the room sees the same live map, scout hints, and item locations in real time.

---

### 4. Starter Showcase Episode: "บ้านร้างในป่ายาง" (`src/stories/rubber-plantation.ts`)

Designed directly from the 2026-12-13 morning brief and registered as the featured default showcase episode in `src/stories/registry.ts` (playable in **Solo** and **Co-op 2–4 players**):

- **Title:** `บ้านร้างในป่ายาง`
- **Subtitle:** `เรือคว่ำกลางคลองมืด · ไพม่อนนำทาง · แผนที่เรียลไทม์`
- **Theme:** `panic-comedy` / `classic-horror` hybrid (authentic eerie atmosphere + Paimon banter + high-stakes chaotic survival)
- **Ambience:** `'forest'`
- **Companion:** `ไพม่อน` (replaces `narrator` role; lively eye-witness companion + scout)
- **Cast:**
  - `narrator` → **ไพม่อน** (AI Companion / Scout)
  - `mint` → **เพื่อนร่วมเรือ / ผู้รอดชีวิต** (adaptive in Co-op)
  - `knight` → **ผีแม่ม่าย / เจ้าของบ้านร้าง** (antagonist voice)
  - `tape` → **เสียงกระซิบปริศนา / เสียงจากชั้น 2**
- **5 Curated Locations & Artworks (`public/images/rubber-house/`):**
  1. `canal_boat` (`canal-boat.jpg`) — **คลองมืดกลางป่ายาง** (Start: dark shadow under boat → boat capsizes! Players must get to shore & check gear)
  2. `riverbank` (`riverbank.jpg`) — **ริมตลิ่งป่ายาง** (Wet landing in dense rubber trees; eerie sounds deeper inside; flashlight/stick spotted)
  3. `house_front` (`house-front.jpg`) — **หน้าบ้านร้างกลางป่ายาง** (Old 2-story wooden house; creaking door + bats bursting out; choice to enter or scout yard)
  4. `floor1_shrine` (`floor1-shrine.jpg`) — **โถงชั้น 1 & ศาลเจ้าที่** (Old wooden cot, **แผ่นยันต์** stuck on the spirit shrine, wooden plank, holy water bowl — key tactical items!)
  5. `floor2_widow` (`floor2-widow.jpg`) — **ชั้น 2 บ้านร้าง** (Creaking floorboards, voices upstairs, confrontation with **ผีแม่ม่าย** — carrying `แผ่นยันต์` / `ขันน้ำมนต์` unlocks banishment/escape; lacking them triggers high-stakes chase/survival)
- **Realtime Off-Script Expansion:** Players can ignore the house, scout the rubber grove, barricade downstairs, or paddle away — `mapDelta` dynamically appends new nodes/items onto the live minimap and transitions smoothly into the existing `diverged` survival frame.
- **4 Distinct Endings:**
  1. `banish_widow_true` (`good`) — Banish the widow ghost using the shrine talisman/ritual and escape the rubber plantation together.
  2. `escape_rubber_grove` (`good`) — Outsmart the ghost or survive off-script chase (`diverged` escape 100%) back to the main road.
  3. `trapped_until_dawn` (`neutral`) — Barricade and survive until sunrise at heavy cost.
  4. `claimed_by_widow` (`bad`) — Cornered without counter-items or fatal reckless choice.

---

## 5. Error Handling & Edge Cases

- **Malformed AI `mapDelta`:** Validated via Zod and passed through `applyMapDelta` sanitizer; invalid node references or missing fields fall back silently to preserving the previous `sceneMap` without crashing the turn.
- **Node Overflow:** Capped at 16 nodes; beyond cap, AI reuses/updates existing nodes so the SVG minimap stays clean and readable.
- **Missing Location Image:** Falls back cleanly to `blueprint.backgroundImage`, then to flat monochromatic `bg-background`.
- **Demo / Offline Fallback Mode:** `director.ts` demo fallback also emits valid Paimon-styled segments and deterministic `mapDelta` transitions for `rubber-plantation` so even without API keys (or during rate limits), the AI Kickoff demo remains playable end-to-end.
- **Co-op State Sync:** `sceneMap` lives inside `GameState.worldState`, which is already serialized and broadcast by the multiplayer room store—zero new realtime transport layer required.

---

## 6. Testing & Verification Plan

1. **Unit Tests (`vitest`):**
   - `src/lib/story/__tests__/scene-map.test.ts`: node discovery, collision-free grid placement, edge creation/blocking, item pickup/use sync with `worldState.inventory`, 16-node cap, malformed delta resilience.
   - `src/lib/ai/__tests__/director.test.ts`: Paimon companion prompt injection, `mapDelta` parsing and application, demo fallback for `rubber-plantation`.
   - `src/components/__tests__/minimap.test.tsx`: `MinimalMinimap` renders visited/hinted nodes, threat/scout markers, item chips, click-to-prefill callbacks, and `audio-only` vs `visual-minimap` toggle behavior.
2. **Build & Typecheck:** `npm run lint`, `npm test`, `npm run build` all pass cleanly.
3. **Live Browser Verification:** Start dev server and verify both `audio-only` and `visual-minimap` modes, Paimon opening turn, minimap node interaction, and Co-op lobby selection on localhost.
