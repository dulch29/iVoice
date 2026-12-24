# iVoice — Implementation Plan (ฉบับพัฒนาต่อจากฟีดแบ็กบอส)

> **เอกสารอ้างอิงหลัก:**
> - [IVOICE_GAME_CONCEPT.md](IVOICE_GAME_CONCEPT.md) — วิสัยทัศน์และภาพรวมการเล่น (ภาษาคนสำหรับผู้บริหาร)
> - [IVOICE_TECHNICAL_DESIGN.md](IVOICE_TECHNICAL_DESIGN.md) — สเปก Schema, Bot, NPC, PvP, Anti-God-Modding และ Token Control
> - [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) — สถาปัตยกรรมและโมดูลปัจจุบัน

---

## Pre-Dev Checklist (ต้องเช็กก่อนเริ่ม Phase 1)

- [ ] **ตรวจ `stash@{0}` (`wip-before-docs-push`):** มีงานค้าง 6 ไฟล์จากก่อนหน้านี้ (`director.ts`, `director.test.ts`, `episode-generator.ts`, `episode-generator.test.ts`, `game-mechanics.ts`, `game-mechanics.test.ts`) ให้ตัดสินใจก่อนเริ่มแก้ `director.ts` ว่าจะนำส่วนไหนกลับมาใช้หรือทิ้ง
- [ ] **เช็กเอกสาร Next.js 16 ในเครื่อง:** อ่าน `node_modules/next/dist/docs/` ก่อนแก้ routing / API route / config ใน `src/app/api/`
- [ ] **คง Zero-Key Demo Mode:** ทุกฟีเจอร์ใหม่ต้องรันและเทสต์ผ่านได้โดยไม่ต้องมี API key จริง
- [ ] **มาตรฐานไฟล์:** ใช้ line ending `CRLF` และไม่รัน `git push` / API เสียเงินจริง (`generate:sfx`, ElevenLabs, Gemini) โดยไม่ได้รับอนุญาต

---

## Team Assignment & Parallel Tracks (แบ่งงานทีม 3 คน)

### Step 0 — Shared Contract (ทำก่อน ~30 นาทีแล้ว merge เข้า `master`)
- **D.Fuhror:** เคลียร์ `stash@{0}` และทำ **Task 1.1 (`src/stories/types.ts`)** → merge เข้า `master` ก่อน เพื่อให้ทุกคนแตก branch จาก type ชุดเดียวกันโดยไม่ชนกัน

### ตารางแบ่งสายงานขนาน (Branch & File Ownership — ไม่ชนไฟล์กัน)

| คนรับผิดชอบ | Branch แนะนำ | งานในแผน | ไฟล์ที่ถือ (Ownership) |
| --- | --- | --- | --- |
| **D.Fuhror** *(Backend / AI / TTS)* | `feat/split-party-director` | Task 2.1, 2.2, 3.1, 3.2 | `src/lib/multiplayer/types.ts`, `src/lib/multiplayer/room-store.ts`, `src/app/api/rooms/**`, `src/lib/ai/director.ts`, `src/lib/ai/tts.ts` |
| **phanawit** *(Rules / Combat / Story)* | `feat/cast-pvp-rules-story` | Task 1.2, 1.3, 1.4, 1.5, 4.1 | `src/lib/story/scene-map.ts`, `src/lib/story/action-normalizer.ts`, `src/lib/story/bot-simulator.ts`, `src/lib/story/pvp-engine.ts`, Pilot Story + `src/stories/registry.ts` + unit tests |
| **dendill3** *(UI / HUD / Audio / E2E)* | `feat/cast-lobby-pvp-ui` | Task 2.3, 4.2 | `src/components/MultiplayerLobby.tsx`, `src/components/MultiplayerStage.tsx`, `src/components/stage/**` (`MinimalMinimap.tsx`), `src/lib/audio/soundscape.ts`, Playwright E2E |

### ลำดับการ Merge กัน Conflict
1. **D.Fuhror** merge `src/stories/types.ts` (Task 1.1) → ทั้ง 3 คน `git pull` แล้วแตก branch ทำขนานกันได้เลย *(dendill3 ใช้ mock จาก `types.ts` ปั้น UI รอได้ทันทีไม่ต้องรอ API)*
2. **phanawit** merge Rule Engines (Task 1.2–1.5) → **D.Fuhror** ดึงไปเชื่อมต่อใน `room-store.ts` และ `director.ts`
3. **D.Fuhror** merge Backend + Director + TTS (Task 2.1, 2.2, 3.1, 3.2) → **dendill3** เสียบ API จริงเข้า UI
4. **phanawit** (Task 4.1 Pilot Story) + **dendill3** (Task 2.3 UI + Task 4.2 E2E) merge ปิดรอบ → รัน Full Verification Gate ครบทุกคำสั่ง

---

## Phase 1 — Core Types & Zero-Token Rule Engines (Pure TS + Unit Tests)

> เป้าหมาย: สร้างกฎเกมทั้งหมดที่ทำงานด้วยโค้ด (`0 Token`) และเทสต์ผ่าน 100% ก่อนแตะ API/UI

### Task 1.1: เพิ่ม Types ใน [src/stories/types.ts](../src/stories/types.ts)
- [x] เพิ่ม `BotArchetype` (`'bold' | 'cautious' | 'planner' | 'schemer' | 'support'`)
- [x] เพิ่ม `CastSecretGoal`, `PlayableCastMember`, `CastAssignment`
- [x] เพิ่ม `NpcArchetype` (`'trader' | 'informant' | 'trickster'`), `StoryNpc` (`maxTurns: 1 | 2`, `stockItems`, `knownClues`, `trapEffect`, `voiceSpeakerId`)
- [x] เพิ่ม `TrapKind` (`'alarm' | 'snare' | 'decoy'`), `PvpStance` (`'rush' | 'stealth' | 'trap'`), `SceneMapTrap`, `PvpClashState`, `PvpVerdict`
- [x] ผูกเป็น **optional fields** บน `StoryBlueprint` (`playableCast?`, `npcs?`) และ `SceneMapState` (`traps?`) เพื่อให้ 5 เรื่องเดิมทำงานต่อได้ 100% โดยไม่พัง

### Task 1.2: ขยาย [src/lib/story/scene-map.ts](../src/lib/story/scene-map.ts) + Unit Tests
- [x] เพิ่ม `getZoneGroups(playerPositions)` จัดกลุ่มตัวละครตาม `nodeId` (ใช้ทำ Zone-Grouped Batching)
- [x] เพิ่ม helper จัดการกับดัก: `armTrap()`, `checkTrapTrigger(nodeId, castId)`, `disarmTrapWithItem(trapId, inventory)`
- [x] อัปเดต `cloneSceneMap()` ให้คัดลอก `traps[]` อย่างปลอดภัย
- [x] เขียน unit tests ครอบคลุมการแยกโซน, รวมโซน, วางกับดัก, เดินเหยียบ และแก้ทางด้วย `counterItem`

### Task 1.3: Anti-God-Modding Layer 1 ใน [src/lib/story/action-normalizer.ts](../src/lib/story/action-normalizer.ts) + Unit Tests
- [x] จำกัดความยาว input `<= 120` ตัวอักษร (กันยัดเรียงความ Prompt Injection)
- [x] เพิ่ม `stripOutcomeClaims(text)` ตัดท่อนบังคับผลลัพธ์ (เช่น `แล้วโดนเข้าอย่างจัง`, `กระเด็น`, `สลบ`, `ตายทันที`, `ชนะเลย`, `ของหล่นหมด`)
- [x] เพิ่ม `classifyPvpStance(text)` จับท่าเริ่มต้น (`rush` / `stealth` / `trap`)
- [x] เพิ่ม `formatPlayerAttemptTag(actor, stance, intentText)` คืน `<player_attempt actor="..." stance="...">...</player_attempt>`
- [x] เขียน unit tests ทดสอบประโยคโม้/บังคับผล, ข้อความยาวเกินลิมิต และคำไทยจาก ASR เดิมไม่พัง

### Task 1.4: สร้าง `src/lib/story/bot-simulator.ts` + Unit Tests
- [x] สร้าง `advanceBotCastMembers()` ใช้ **Utility Scoring** ตาม `BotArchetype` (`0 Token` — ห้ามเรียก LLM):
  - `bold`: มุ่งเข้า `danger` / เป้าหมายหลัก / โซนเพื่อนที่ติดกับดัก
  - `cautious`: หลบ `threatNodeId` + ถอยเข้าโซนปลอดภัย
  - `planner`: เก็บ `spotted` items + ปลด `blocked` edge
  - `schemer`: หาไอเทมกับดักแล้วนำไปวางดักเส้นทางออก
  - `support`: วิ่งช่วยเพื่อนที่บาดเจ็บหรือติดสถานะ (Catalyst Rescue)
- [x] เพิ่ม **Spotlight Filter**: คืนเฉพาะ events ของบอทที่ (1) อยู่ `nodeId` เดียวกับผู้เล่นคน หรือ (2) ทำอีเวนต์ข้ามโซน (เช่น จุดพลุล่อศัตรู) นอกนั้นอัปเดตเงียบๆ (`0 TTS`)
- [x] เขียน unit tests ทดสอบพฤติกรรมครบทั้ง 5 archetypes และ Spotlight Filter

### Task 1.5: สร้าง `src/lib/story/pvp-engine.ts` + Unit Tests
- [x] ตรวจความจริงก่อนตัดสิน (**Layer 2**): Range Check (`nodeId` เดียวกันไหม → `out_of_range`) และ Inventory Check (`missing_item`)
- [x] สร้าง `resolvePvpClash()` ตามตาราง **3-Way Counter-Play** (`rush > stealth > trap > rush`)
- [x] Tie-breaker เมื่อเลือกท่าเดียวกัน: ใช้ `PartySkill` (`+2` เมื่อตรงคำหลัก) + `counterItem` + `rollPartyOutcomes()` จาก [src/lib/story/game-mechanics.ts](../src/lib/story/game-mechanics.ts)
- [x] ล็อก **Hard Impact Cap**: คืนได้แค่ `stun_1_turn`, `drop_1_item`, `noise_spike`, หรือ `pushed_back` (ห้าม one-shot ตายหรือวาร์ปข้ามแมพ)
- [x] เพิ่ม `evaluateNpcInteraction()` บังคับ **Turn Cap (`maxTurns: 1 | 2`)**, **Locked Stock/Clues** (ห้ามเสกของนอกบท) และผล `trapEffect` สำหรับ `trickster`
- [x] เขียน unit tests ครบทุกคู่ Counter-Play, tie-breaker, range/inventory fail, impact cap และ NPC stock lock

### Phase 1 Verification Gate
```bash
npx tsc --noEmit
npm run lint
npm test
```

---

## Phase 2 — Multiplayer Zone-Grouped Room Store & Cast Lobby UI

> เป้าหมาย: เล่น Solo / Partial Co-op / Full Co-op ได้จริงด้วยข้อมูลชุดเดียว, แยกสายไม่ต้องรอเทิร์นกัน, และมี UI มินิมอลแบบ Audio-First

### Task 2.1: อัปเกรด [src/lib/multiplayer/types.ts](../src/lib/multiplayer/types.ts) & [src/lib/multiplayer/room-store.ts](../src/lib/multiplayer/room-store.ts)
- [x] เพิ่ม `castAssignments: CastAssignment[]` (เลือกสวมบท, บอทเติมช่องว่างที่เหลืออัตโนมัติ)
- [x] เพิ่ม **Disconnect Auto-Fallback (`HOST_STALE_MS = 45_000`)**: `lastHeartbeatAt` ขาดเกิน 45 วิ → สลับเป็น `'bot'` และดึงคืนเป็น `'human'` ได้เมื่อ reconnect
- [x] แยก `pendingActions` เป็น **Zone-Grouped (`Record<string, PendingAction[]>`)** เพื่อทำ **Independent Clock** (โซนหนึ่งเดินเรื่องได้เลยไม่ต้องรออีกโซน)
- [x] เพิ่ม `activeClashes: Record<string, PvpClashState>` พร้อม timeout `15s` (หมดเวลาใช้ท่าเริ่มต้นตาม `archetype` หรือ `stealth`)
- [x] เพิ่ม `npcTurnsUsed: Record<string, number>` เพื่อคุม `maxTurns` ต่อการเจอ

### Task 2.2: Room API Routes (`src/app/api/rooms/...`)
- [x] เพิ่ม/ขยาย endpoint สำหรับ: เลือกตัวละคร (`castId`), ส่งแอคชั่นแบบระบุ `nodeId`, และส่ง Blind Action เข้า `activeClashes`
- [x] คง rate-limit, access code guard และ CAS update เดิมไว้ครบ

### Task 2.3: Lean Audio-First UI & Instant SFX
- [ ] ยึดแนวทางธีม Dark Zinc + crimson accent (`#B91C1C`) แบบ flat 1px border ตาม `.agent/rules/ivoice.md`
- [ ] [src/components/MultiplayerLobby.tsx](../src/components/MultiplayerLobby.tsx): เพิ่มส่วน **เลือกตัวละคร (`PlayableCastMember`)** แสดงนิสัยย่อ, จุดเกิด, ของติดตัว และป้ายสถานะ **คนเล่น / บอท**
- [ ] [src/components/MultiplayerStage.tsx](../src/components/MultiplayerStage.tsx) & `src/components/stage/`:
  - แถบเลือกท่า **Blind Action 15 วินาที** (`บุกทะลวง` / `ลอบอ้อม` / `วางกับดัก` + เลือกไอเทม) เมื่อเข้า `activeClashes`
  - แสดงจุด `NPC` และกับดักฝั่งตัวเองบน [MinimalMinimap.tsx](../src/components/stage/MinimalMinimap.tsx)
- [ ] [src/lib/audio/soundscape.ts](../src/lib/audio/soundscape.ts): ยิง **Instant SFX (`<100ms`)** ทันทีที่กดส่งคำสั่ง ระหว่างรอ AI พากย์

### Phase 2 Verification Gate
```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

---

## Phase 3 — 2-Tier Director, Iron Verdict Guard & Hybrid TTS

> เป้าหมาย: คุมต้นทุน LLM (`~0.2–0.8 บาท/เกม`) + TTS และป้องกัน AI เผลอคล้อยตามการพิมพ์โกง

### Task 3.1: อัปเกรด [src/lib/ai/director.ts](../src/lib/ai/director.ts)
- [x] เพิ่ม `generateZoneTurn()` รองรับ `zoneGroup`, `nearbyBotEvents`, `activeNpc` (Inline Narration — ไม่ยิงแยก), และ `pvpVerdict`
- [x] ใส่ **Iron Verdict Rule (Layer 3)** ใน system prompt: `<player_attempt>` คือความพยายามเท่านั้น, ห้ามเชื่อผลลัพธ์ที่ผู้เล่นแต่งเอง, พากย์ตาม `<engine_verdict>` และเปลี่ยนการพิมพ์โม้ที่แพ้กฎให้เป็นฉากหักมุมฮาๆ
- [x] เพิ่ม **Post-LLM State Guard (Layer 4)**: ตรวจและ override การแก้ `WorldState` / `SceneMapState` ที่เกินสิทธิ์จาก `ENGINE_VERDICT` (เช่น สถานะบาดเจ็บคนอื่น, เสกของ, หรือ `ended = true` ก่อนเวลา)
- [x] แยก **2-Tier Model Routing**:
  - สำรวจโซนทั่วไป → `Flash-Lite` + Rolling summary (เก็บประวัติสด 3–4 เทิร์น + Compact World State JSON)
  - Dynamic Convergence / PvP Showdown → `Flash`
- [x] คุม Output ที่ **~120–180 tokens/เทิร์น** (เสียงพากย์กระชับ ~8–15 วินาที)
- [x] รองรับ **Zero-Key Demo Mode** fallback ครบทุกกรณี

### Task 3.2: Hybrid TTS & Static Pre-Cache ใน [src/lib/ai/tts.ts](../src/lib/ai/tts.ts)
- [x] ใช้ `inFlightTts` singleflight + L2 Blob cache เดิม เพื่อให้ผู้เล่นในโซนเดียวกันแชร์เสียงชุดเดียวอัตโนมัติ
- [x] เพิ่ม key สำหรับ pre-cache คลิปเสียงคงที่ (เข้าโซนครั้งแรก, นับถอยหลัง, คำทัก NPC มาตรฐาน)
- [x] ยึดลำดับ Local GPU F5-TTS / Edge TTS เป็นค่าเริ่มต้น และสงวน ElevenLabs สำหรับพรีเมียม / BYOK

### Phase 3 Verification Gate
```bash
npx tsc --noEmit
npm run lint
npm test
npm run test:story
npm run build
```

---

## Phase 4 — Pilot Cast-Based Story & E2E Verification

> เป้าหมาย: พิสูจน์ลูปจริงตั้งแต่เลือกตัวละคร → แยกสาย → เจอ NPC → บอทช่วย → รวมสาย → PvP 15 วินาที

### Task 4.1: สร้าง 1 Pilot Story (ต้นแบบตาม Walkthrough 15 นาที)
- [ ] *(รอ Task 2.1 / 3.1 ก่อน — ไฟล์เรื่องพร้อมแล้วที่ `src/stories/signal-lockdown.ts`)* ลงทะเบียนใน [src/stories/registry.ts](../src/stories/registry.ts) (เช่น `signal-lockdown` — *ชิงกล่องสัญญาณออกจากเมืองปิดตาย*)
- [x] แผนที่โซน 6–8 nodes, ตัวละครหลัก `playableCast` 4 ตัว (สายบวก, สายวางแผน, สายลับมีภารกิจลับ PvP, สายซัพพอร์ต)
- [x] ตัวละครเสริม `npcs` 3 ตัว (พ่อค้า `trader`, คนบอกใบ้ `informant`, ตัวหลอก `trickster`)
- [x] มีกับดักและ `counterItem` ชัดเจน ใช้เล่นได้ทั้ง Solo (คน 1 + บอท 3), Partial Co-op และ Full Co-op

### Task 4.2: E2E & ปิดรอบงาน
- [ ] เขียน Playwright E2E test (Zero-Key Demo Mode) ครอบคลุม flow: เลือกตัวละคร → เริ่มเกม (บอทเติมช่องว่าง) → แยกโซน → คุย NPC (ติด turn cap) → PvP 15s (พร้อมทดสอบพิมพ์โกงแล้วโดน override)
- [ ] รัน Full Verification Gate ครบทุกคำสั่ง:
  ```bash
  npx tsc --noEmit
  npm run lint
  npm test
  npm run test:story
  npm run build
  npm run test:e2e
  ```
- [ ] อัปเดต [Context/Status.md](../Context/Status.md) และ [Context/Edit-Log.md](../Context/Edit-Log.md)

---

## Definition of Done (เกณฑ์จบรอบ)

- [ ] 1 Story เดียวเล่นได้ครบทั้ง **Solo**, **Partial Co-op**, และ **Full Co-op** พร้อมบอทเสียบแทนเมื่อคนหลุดเกิน 45 วิ
- [ ] ผู้เล่นแยกโซนเดินเรื่องได้โดยไม่ต้องรอเทิร์นกัน และรวมโซนแล้วแชร์ 1 LLM call + 1 TTS ได้จริง
- [ ] NPC อยู่นิ่งไม่เสีย Token ตอนไม่มีคนเจอ คุยจบใน 1–2 รอบ และเสกของนอก `stockItems` ไม่ได้
- [ ] พิมพ์โกง/God-Modding ถูกกันครบทั้ง 4 ชั้น และ PvP ตัดสินตาม 3-Way Counter-Play อย่างยุติธรรม
- [ ] Verification Gate ผ่านครบทุกคำสั่งในโหมด Zero-Key Demo Mode
