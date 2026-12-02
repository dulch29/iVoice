# Friend's Tasks (Game Design, Story & Immersion)

> แผนหลัก & โครงสร้างระบบ: [plan.md](./plan.md) · งานฝั่ง Engineering: [tasks-you.md](./tasks-you.md)

**ไฟล์ที่คุณรับผิดชอบหลัก:** `src/stories/*.ts`, `public/audio/`, `src/lib/audio/`, `src/components/`  
*(ทำขนานบน branch ของตัวเองแล้วเปิด PR เข้า `master` ได้เลย ไม่ชนกับงานฝั่ง Backend/AI)*

---

## Phase 1: Foundation & Replayability

### Task 3: Save/Resume & Endings Collection (`ปลดล็อกฉากจบ`)
**Branch:** `feat/task-3-save-endings` · **Scope:** Small (2 files)

เซฟความคืบหน้าการเล่นลง `localStorage` เพื่อไม่ให้หลุดเวลารีเฟรชหน้าเว็บ และเพิ่มระบบสะสมฉากจบเพื่อกระตุ้นให้คนเล่นซ้ำหลายรอบ

**Acceptance criteria:**
- [ ] เซฟ `GameState` อัตโนมัติทุกเทิร์น; ถ้ามีเซฟค้างอยู่ หน้าแรกแสดงปุ่ม `"เล่นต่อ (23:51)"` คู่กับ `"เริ่มเรื่องใหม่"`
- [ ] เมื่อเล่นจบ บันทึก `endingId` ลง `localStorage` และโชว์จำนวนที่ปลดล็อกแล้ว (`ปลดล็อกฉากจบแล้ว X / 5 แบบ`) ในหน้าแรกและ Notes
- [ ] ป้องกัน SSR (`typeof window !== 'undefined'`) ไม่มี hydration warning

**Files likely touched:**
- `src/lib/storage/progress.ts` *(new)*
- `src/components/GameStage.tsx`

**Verification:** `npx tsc --noEmit && npm run lint && npm run build` + ทดสอบรีเฟรชกลางเกมแล้วเล่นต่อจากเวลาและ `worldState` เดิมได้

---

## Phase 2: New Episode & Immersion

### Task 5: Episode #2 (**「คลื่นแทรกบนทางด่วนตีสอง」**) + Story Selector
**Branch:** `feat/task-5-episode-2` · **Scope:** Medium (4 files) · **Depends on:** Task 2 (`registry.ts`)

แต่งเนื้อเรื่องด่านที่ 2 ให้เข้ากับฟีล **"เล่นตอนเบื่อ / ตอนขับรถกลางคืน"** — ฉากในรถบนทางด่วนเปลี่ยวตอนตี 2 ที่มีคลื่นวิทยุและเสียง GPS แปลกๆ แทรกเข้ามา พร้อมหน้าเลือกตลับเทปแบบ Minimal

**Acceptance criteria:**
- [ ] สร้าง `src/stories/highway-2am.ts` มี `truthSheet`, ตัวละคร 4 เสียง (ผู้บรรยาย, เสียงวิทยุ/GPS, เพื่อนที่นั่งข้างๆ, เสียงสายเข้าจากด่านเก็บเงิน), `initialWorldState`, `openingTurn`, และฉากจบ 4–5 แบบ
- [ ] ลงทะเบียนใน `src/stories/registry.ts` และเลือกสลับเล่นระหว่าง *ห้องชมรมชั้น 4* กับ *ทางด่วนตีสอง* ได้บนหน้าแรก (`StorySelector.tsx`)
- [ ] แสดงจำนวนฉากจบที่ปลดล็อกแล้วของแต่ละตลับเทป

**Files likely touched:**
- `src/stories/highway-2am.ts` *(new)*
- `src/stories/registry.ts`
- `src/components/StorySelector.tsx` *(new)*
- `src/components/GameStage.tsx`

**Verification:** `npx tsc --noEmit && npm run lint && npm run build` + ลองเล่น Episode #2 อย่างน้อย 3 เทิร์น

---

### Task 6: Dynamic Horror Atmosphere & ElevenLabs SFX v3 Pack
**Branch:** `feat/task-6-sfx-atmosphere` · **Scope:** Small (3–4 files + audio) · **Depends on:** Task 5

ทำให้การเปลี่ยนแปลงของ `WorldState` *รู้สึกได้จริง* ทั้งทางเสียงและแสงบนหน้าจอ และเพิ่ม SFX ธีมรถยนต์/ทางด่วนด้วย `npm run generate:sfx`

**Acceptance criteria:**
- [ ] เพิ่มไฟล์เสียงใหม่ใน `scripts/generate-sfx.mjs` (เช่น `car_rain_loop.mp3`, `radio_static.mp3`, `car_horn_distant.mp3`, `brakes_screech.mp3`) แล้วเจนเข้า `public/audio/`
- [ ] เมื่อ `worldState.lightsOn === false` หน้าจอหรี่มืดลง (`bg-black`) และมีจังหวะกระตุกเบาๆ ตาม tension; เมื่อเจอเบาะแสใหม่มีสัญญาณเสียง/จุดแจ้งเตือนเงียบๆ
- [ ] ปรับระดับเสียง Rain / Car Ambience / SFX ให้พอดี ไม่กลบเสียงพากย์ภาษาไทย

**Files likely touched:**
- `scripts/generate-sfx.mjs`
- `public/audio/ambient/*`, `public/audio/sfx/*`
- `src/lib/audio/soundscape.ts`
- `src/components/GameStage.tsx`

**Verification:** `npx tsc --noEmit && npm run build` + เทสต์ด้วยหูฟังจริงเช็กว่าเสียงไม่แตกและได้ยินเสียงพูดชัด

---

## Phase 3: Shareability & Mobile QA

### Task 8B: Spoiler-Free Share Card, OG Tags & Mobile QA
**Branch:** `feat/task-8-share-mobile-qa` · **Scope:** Small (2 files) · **Depends on:** Phase 2

เพิ่มปุ่มคัดลอกผลลัพธ์ฉากจบแบบไม่สปอยล์ไปอวดเพื่อนใน LINE / Discord และตรวจความเรียบร้อยบนมือถือ

**Acceptance criteria:**
- [ ] หน้าจบเกมมีปุ่ม `"คัดลอกผลลัพธ์ไปอวดเพื่อน"` คัดลอกข้อความสั้นๆ (ชื่อเรื่อง, เวลาที่รอด, ชื่อฉากจบ, จำนวนเบาะแส, ลิงก์เล่น)
- [ ] `src/app/layout.tsx` มี OpenGraph metadata (`og:title`, `og:description`) เวลาส่งลิงก์ในแชทแล้วขึ้นการ์ดสวย
- [ ] เทสต์บนมือถือจริง (iOS Safari / Android Chrome) ผ่าน HTTPS (`ivoice-pi.vercel.app`) ว่าเสียงและไมค์ทำงานลื่น

**Files likely touched:**
- `src/components/GameStage.tsx`
- `src/app/layout.tsx`

**Verification:** `npx tsc --noEmit && npm run lint && npm run build` + เทสต์บนมือถือจริงหลัง Deploy
