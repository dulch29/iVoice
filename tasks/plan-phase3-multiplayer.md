# Implementation Plan: Phase 3 — Co-op Multiplayer Rooms (2–4 Players)

> Main roadmap: [plan.md](./plan.md) · Target deadline: **12 Dec 2026**

## Goal

Enable **2–4 players** to join the same iVoice horror episode via a **4-character room code** (e.g. `K7M2`), listen to the **same synchronized audio turn**, submit their own voice/text actions simultaneously each turn, and have the **AI Game Master weave every player's action together** into the next turn's outcome.

Zero external services required to start (runs immediately on `localhost` and Vercel via Next.js API routes + 1.5s lightweight polling, with a clean storage adapter ready to swap to Upstash Redis / Vercel KV later).

---

## Architecture Overview

```mermaid
flowchart LR
    Host["Host (Phone / Laptop)"] -->|POST /api/rooms| Store["Room Store (In-Memory + Optional KV)"]
    P2["Player 2..4"] -->|POST /api/rooms/[code]/join| Store
    Host & P2 -->|GET /api/rooms/[code] (1.5s poll)| Store
    Host & P2 -->|POST /api/rooms/[code]/action| Store
    Store -->|All ready OR Host triggers resolve| GM["director.ts (Multi-Player Prompt)"]
    GM -->|DirectorTurnResponse + version++| Store
    Store -->|Synced Turn + Audio Queue| Host & P2
```

### Core Design Decisions

1. **Room Lifecycle (`status: 'lobby' | 'playing' | 'resolving' | 'ended'`)**
   - **Lobby:** Host picks any built-in (or custom) episode, enters nickname, gets a 4-char code (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` — no ambiguous `0/O/1/I`). Up to 4 players join with nickname + code.
   - **Playing:** Host clicks `"เริ่มฟังเทปพร้อมกัน"` → room enters `playing` (`turnVersion = 1`), every client unlocks `AudioContext` on tap and plays `openingTurn.segments` in sync.
   - **Simultaneous Co-op Turn:**
     - Each player speaks or types their own action (`POST /api/rooms/[code]/action`), which records `pendingActions[playerId] = { playerName, text, submittedAt }`.
     - Players see live readiness indicators (`"พร้อมแล้ว 2/3 คน"`).
     - When **all active players submit** (or **Host clicks "ให้ AI ตัดสินเลย"**), the server atomically locks the room (`status = 'resolving'`), combines all actions into a structured multi-player input:
       ```
       การกระทำของผู้เล่นทุกคนในเทิร์นนี้:
       - [ชื่อผู้เล่น 1]: "ฉันจะเดินไปล็อกประตู"
       - [ชื่อผู้เล่น 2]: "ฉันจะจี้ถามฟ้าเรื่องคลื่น 91.5"
       ```
     - Calls `generateNextTurn(blueprint, room.gameState, combinedInput)` (with multi-player context so characters address players by name!), increments `turnVersion`, clears `pendingActions`, and sets `status = 'playing'` (or `'ended'`).
   - **Client Audio Sync:** Every client watches `room.turnVersion`. Whenever `turnVersion` increases, the client automatically plays `room.currentTurn.segments` and updates `gameState` + `transcript`.

2. **Storage Adapter (`src/lib/multiplayer/room-store.ts`)**
   - Clean async interface (`createRoom`, `getRoom`, `joinRoom`, `startRoom`, `submitRoomAction`, `resolveRoomTurn`, `leaveRoom`).
   - Default implementation uses an in-memory `Map` with automatic TTL cleanup (rooms expire after 60 minutes of inactivity, max 200 concurrent rooms).
   - Ready to swap to Upstash Redis REST (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) in 20 lines without touching any route or UI if multi-region Vercel scaling is needed.

3. **Security & Cost Guardrails**
   - All room endpoints protected by `guardApiRequest` (passcode gate + per-IP rate limits) and `readJsonBodyWithLimit`.
   - Player identity uses an opaque random `playerId` stored in `sessionStorage` so nobody can spoof another player's action or trigger host-only actions (`start`, `forceResolve`).
   - **Shared Turn Cost:** 4 players in one room still make **only 1 LLM call per turn** (instead of 4 separate calls) — cutting API usage by 75% for classroom/group play!

---

## File Breakdown

### New Files
- `src/lib/multiplayer/types.ts` — `MultiplayerRoom`, `RoomPlayer`, `PendingAction`, `RoomPublicView`
- `src/lib/multiplayer/room-store.ts` — Room CRUD, 4-char code generator, TTL pruning, atomic turn-resolve lock, combined multi-player prompt formatter
- `src/app/api/rooms/route.ts` — `POST /api/rooms` (create room)
- `src/app/api/rooms/[code]/route.ts` — `GET /api/rooms/[code]` (poll room state), `POST /api/rooms/[code]` (start game / force resolve / rematch)
- `src/app/api/rooms/[code]/join/route.ts` — `POST /api/rooms/[code]/join` (join room with nickname)
- `src/app/api/rooms/[code]/action/route.ts` — `POST /api/rooms/[code]/action` (submit player action; auto-resolves when all players submitted)
- `src/components/MultiplayerLobby.tsx` — Minimal dark Zinc lobby (Create / Join with 4-char code, copy invite code, live player roster, Host Start button)
- `src/components/MultiplayerStage.tsx` — Co-op listening stage reusing `HorrorAudioEngine`, `WaveformVisualizer`, voice/text input, live `"พร้อมแล้ว X/N คน"` status, and Host `"ตัดสินเลย"` button

### Modified Files
- `src/lib/ai/director.ts` — Accept optional `playerNames?: string[]` in `generateNextTurn` so the GM prompt instructs characters to react to multiple players by name and weave their simultaneous actions together.
- `src/components/StartScreen.tsx` & `src/components/GameStage.tsx` — Add minimal `"เล่นกับเพื่อน (2–4 คน)"` entry button on `StartScreen` that switches cleanly into `MultiplayerLobby` / `MultiplayerStage` (preserving Solo mode untouched).

---

## Task Checklist

- [x] **Task M1:** Multiplayer types & room store (`src/lib/multiplayer/types.ts`, `room-store.ts`)
- [x] **Task M2:** Multi-player awareness in `director.ts` (`playerNames` support)
- [x] **Task M3:** Room API endpoints (`/api/rooms`, `/api/rooms/[code]`, `/join`, `/action`) with rate-limit & payload-size guards
- [x] **Task M4:** `MultiplayerLobby.tsx` + `MultiplayerStage.tsx` + entry toggle in `StartScreen.tsx` / `GameStage.tsx`
- [x] **Task M5:** Two-tab live test (Host + Player 2 create → join → start → both submit actions → synced AI response + audio) + `test:story`, `tsc`, `lint`, `build`

---

## Risks & Mitigations

| Risk | Mitigation |
|---|---|
| **Vercel multi-instance memory isolation** (2 players hitting different serverless containers) | Works reliably on `localhost` and single warm Vercel region; clean async store interface allows plugging in Upstash Redis REST env vars later with zero UI/API changes. |
| **Audio autoplay blocked on Player 2's browser** when Host starts | Player 2 taps `"พร้อมฟังเสียง"` (or Join button) which unlocks `AudioContext` inside a user gesture before playback begins. |
| **One player AFK stalls the whole room** | Host always has a `"ให้ AI ตัดสินเลย"` button once >= 1 player has submitted (plus Crisis countdown auto-resolves). |
| **Double LLM call if 2 players submit at the exact same millisecond** | Server checks and flips `room.status = 'resolving'` synchronously before awaiting `generateNextTurn`. |
