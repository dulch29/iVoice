# Spec & Plan: Voice Immersion Pack (Inspired by *3AM Stories*)

- **วันที่:** 2026-12-16
- **Owner หลัก:** Person B (`ปัน` — Game Design, Story, Audio & UI)
- **Reference Research:** [docs/research/3am-stories-deep-research.md](../../research/3am-stories-deep-research.md)
- **สถานะฝั่ง Person A (ทำเสร็จแล้ว):**
  - ✅ **Streaming Segment-0 Pipeline** (`src/lib/ai/director.ts`, `src/lib/ai/tts.ts`, `src/app/api/story/turn/route.ts`) — เริ่ม pre-warm TTS ทันทีที่ `segments[0]` จบใน stream
  - ✅ **Cross-Run Memory** (`src/lib/storage/progress.ts`, `src/lib/ai/director.ts`, `src/components/GameStage.tsx`) — บันทึกสรุปรอบล่าสุดและส่งเข้า prompt ให้ AI Director หยอดเดจาวูข้ามรอบอัตโนมัติ

---

## 1. เป้าหมาย (Why This Matters)

จากการแกะเกม *3AM Stories* (`neninx10.itch.io/3am-stories`) ด้วยเลนส์ **MDA / Core Loop / Flow**:
1. **ปิดรอยต่อความเงียบ `<100ms` (Flow):** แม้ฝั่ง AI จะลด latency ด้วย Streaming Segment-0 แล้ว แต่ช่วง `1–3s` ระหว่างพูดจบกับเสียงแรกยังคงต้องมี **Diegetic Audio Filler** กลบทันที
2. **แก้ Dominant Strategy (MDA):** ปุ่ม 3 ช้อยส์ที่โชว์ตลอด + เงียบได้ไม่จำกัด ทำให้ผู้เล่นเผลอ "นั่งคลิก" แทน "พูดจริง" → ต้องมีโหมด **Voice-First / Dead Air Pressure**
3. **Peak Horror Moment ต้นทุน \$0:** *3AM Stories* อัดเสียงผู้เล่นเก็บใน RAM แล้วเปิดย้อนหลอนทีหลัง — iVoice มี `MediaRecorder` + `haunted_tape`/`phone_call` DSP พร้อมอยู่แล้ว ทำได้ทันทีโดยไม่เสียค่า TTS

---

## 2. Scope & Zero-Conflict Ownership (ฝั่งปัน)

โฟลเดอร์หลักที่แก้: `src/lib/audio/`, `public/audio/`, `src/components/`, `src/lib/storage/options.ts`, `src/stories/*.ts`
*(ไม่ต้องแตะ `src/lib/ai/director.ts`, `src/lib/ai/tts.ts`, หรือ `src/app/api/story/turn/route.ts`)*

---

## 3. Feature Specs (Phase 1 — Core Loop Upgrade ทุกตอน)

### Feature 1: Instant Diegetic Audio Filler (`<100ms` Feedback)
- **พฤติกรรม:** ทันทีที่ผู้เล่นส่งคำพูด/คำสั่ง (`isLoadingTurn` เปลี่ยนเป็น `true`) ให้เล่นเสียง filler สั้น `<0.8s` จาก `HorrorAudioEngine` ก่อนเริ่ม thinking loop เช่น:
  - ธีม `car` / `radio` → เสียงคลิกไมค์ + ซ่าวิทยุสั้น
  - ธีม `forest` (ไพม่อน) → เสียงสูดหายใจ / เสียงใบไม้ไหว / อุทานสั้น
  - ธีม `room` / `condo` → เสียงลมหายใจ / แกรกกรากเบาๆ
- **กฎสำคัญ:**
  - ต้องเบาและสั้น (`<= 800ms`) ไม่ทับกับเสียงพูดจริง (ตัด/fade ทันทีเมื่อ segment 0 เริ่มเล่น)
  - ห้ามเรียก TTS API เพิ่ม — ใช้ procedural Web Audio หรือไฟล์สั้นใน `public/audio/` ที่ preload ไว้แล้ว
- **ไฟล์ที่เกี่ยวข้อง:** `src/lib/audio/soundscape.ts`, `src/components/GameStage.tsx`, `src/components/TurnProcessingBeat.tsx`

### Feature 2: Optional "Voice-First / Dead Air Pressure" Mode
- **พฤติกรรม:**
  - เพิ่ม toggle `voiceOnlyMode?: boolean` ใน `src/lib/storage/options.ts` (default `false` เพื่อไม่กระทบ accessibility / ผู้เล่นที่ไม่มีไมค์)
  - เมื่อเปิด `voiceOnlyMode`:
    - ซ่อนปุ่มช้อยส์ 3 ข้อใน `StageActionBar.tsx` (เหลือแค่ปุ่มเล็ก "แอบดูตัวเลือก" เผื่อติดจริง) และเน้นแถบไมค์ + live audio level meter
    - อัปเกรด `IDLE_NUDGE_DELAY_MS` (`14s` ใน `TurnProcessingBeat.tsx`) ให้ทำงานเป็น **Dead Air Timer**:
      - เงียบเกิน `10s`: แสดงแถบเตือน `DEAD AIR` สี crimson (`#B91C1C`) แบบ flat 1px border
      - เงียบเกิน `14s`: เล่นเสียงทวงคำตอบจาก `soundscape.ts` (เช่น เสียงเคาะ/ซ่า/คู่หูเรียก) และค่อยๆ ขยับบรรยากาศกดดันขึ้น
- **UI Guardrails:** คงโทน Dark Zinc (`#09090B`), flat 1px border (`#27272A`), single crimson accent (`#B91C1C`), ห้าม gradient หรือ glassmorphism
- **ไฟล์ที่เกี่ยวข้อง:** `src/lib/storage/options.ts`, `src/components/stage/StageActionBar.tsx`, `src/components/TurnProcessingBeat.tsx`, `src/components/GameStage.tsx`

### Feature 3: Player Voice Echo (RAM-Only Replay ผ่าน Horror DSP)
- **พฤติกรรม:**
  - เมื่อผู้เล่นพูดผ่านไมค์ใน `useVoiceInput.ts` ให้เก็บ `Blob` / `AudioBuffer` สั้น (`1.5–4 วินาที`) ล่าสุดไว้ **เฉพาะใน Browser Memory (RAM)** จำนวนไม่เกิน 2 คลิป (ล้างทิ้งเมื่อปิดหน้า/จบเกม, **ห้ามส่งขึ้นเซิร์ฟเวอร์เด็ดขาด**)
  - ในจังหวะ `tension >= 70` หรือเข้า Beat 4–5 (จำกัดไม่เกิน 1 ครั้งต่อรอบเพื่อไม่ให้เฝือ) ให้ `HorrorAudioEngine` ดึงเสียงผู้เล่นที่อัดไว้มาเปิดย้อนเบาๆ ผ่าน `haunted_tape` หรือ `phone_call` DSP chain + `StereoPannerNode` (แพนสลับซ้าย/ขวา)
- **Fallback:** ถ้าผู้เล่นพิมพ์อย่างเดียวหรือเบราว์เซอร์ไม่อนุญาตไมค์ ให้ข้ามเงียบๆ ไม่มี error
- **ไฟล์ที่เกี่ยวข้อง:** `src/components/stage/useVoiceInput.ts`, `src/lib/audio/soundscape.ts`, `src/components/GameStage.tsx`

---

## 3.5 Playthrough, Audio & UI Guardrails (จากรีวิวสตรีมเมอร์จริงบน YouTube)

อ้างอิงจาก playthrough จริง (`zbing z.` 394K, `Thanks For Watching` 122K, `Nontakan Ns.` 51K, `Jubjang Ch.`, `BeeBestZone`):

1. **Audio Clarity Guardrail (สำคัญมาก):**
   - สตรีมเมอร์บ่นตรงกันว่าถ้าเอฟเฟกต์โทรศัพท์/เสียงตื๊ดๆ แรงเกินไปจะฟังภาษาไทยไม่ออกจนต้องมานั่งอ่านซับแทน
   - **กติกาสำหรับ iVoice:** จูน `phone_call` / `haunted_tape` / `car_radio` DSP ใน `soundscape.ts` ให้ **คงความชัดของเสียงพูดไทยเป็นหลัก** (เน้น stereo pan ซ้าย/ขวา + เสียงหายใจใกล้หู + low-volume static แทน distortion หนักๆ)
2. **Emotional Arc (ขำให้การ์ดตก → บีบช้าๆ → ปิดช็อตไวรัล):**
   - **Act 1:** เปิดด้วยมุก/บทบาทที่ชวนคุยสนุก (เช่น ไพม่อนแซวหรือแชทจำลองปั่น) เพื่อให้ผู้เล่นเริ่มพูดออกเสียงโดยไม่เขิน
   - **Act 2:** เน้น *soft jumpscare / audio intimacy* (เสียงใกล้หู, จำคำพูดต้นเกมมาทัก) แทนเสียงกรี๊ดดังๆ
   - **Act 3:** จับคู่ **Player Voice Echo** กับ **Fourth-Wall Ending Cue** (เช่น ทักคนฟังที่นั่งอยู่หน้าจอ/หลังเก้าอี้) เพื่อสร้างช็อตที่คนอยากตัดคลิปแชร์
3. **Diegetic UI Patterns (ทำบน 2D Dark Zinc ได้เลย ไม่ต้องทำ 3D):**
   - **Live Mic Level Meter + Real-time STT Subtitle:** ให้ผู้เล่นและคนดูสตรีมเห็นชัดทันทีว่าไมค์รับเสียงและแปลงคำไทยได้เป๊ะ (`StageActionBar.tsx`)
   - **Diegetic Telemetry (`DEAD AIR` / ตัวเลขสถานะสด):** แสดงแรงกดดันเป็นตัวเลข/ป้ายไฟ 1px border (`#B91C1C`) แทนข้อความอธิบายยาวๆ
   - **UI Anomaly เป็นเครื่องมือหลอน:** ในตอนที่มีแชท/บันทึก สามารถใส่กิมมิคข้อความปริศนาโผล่แล้วเปลี่ยนเป็น `ข้อความนี้ถูกลบ` หรือตัวเลขเวลาหยุดนิ่ง
   - **Tactile Micro-Control:** เพิ่มปุ่ม/สวิตช์ diegetic ที่กดโต้ตอบได้จริงในฉาก (เช่น สวิตช์ไฟ, ปุ่มกดเทป) เพื่อไม่ให้หน้าจอนิ่งเกินไประหว่างฟัง

---

## 4. Phase 2 (Optional ต่อยอดหลัง Phase 1 นิ่ง): Flagship Improv Episode

### Episode Archetype: ดีเจรายการผีตีสาม / สายด่วนกะดึก (~9–12 นาที)
- **Hook:** ผู้เล่นรับบท **ดีเจรายการผีรอบดึก** หรือ **เจ้าหน้าที่รับสายฉุกเฉินกะดึก** — บทบาทที่บังคับให้ต้องพูดโต้ตอบออกเสียงเป็นธรรมชาติ (เหมาะกับสตรีมเมอร์มาก)
- **Diegetic UI เสริมเฉพาะตอน:** แผง **Live Chat Ticker + ยอดคนฟัง** (1px flat border dark Zinc) ที่อัปเดตตาม `tension` และ `gmDecision.outcomeTone`
- **จุดที่เหนือกว่า *3AM Stories*:** เพราะรันบน AI Director จริง + Cross-Run Memory ผู้เล่นสามารถด้นสดนอกบท (`diverged`) ได้จริงไม่ติดรางตายตัว
- **ไฟล์ที่เกี่ยวข้อง:** `src/stories/<new-episode>.ts`, `src/stories/registry.ts` (ประสาน Person A ตอนลงทะเบียน), `src/components/stage/`

---

## 5. Implementation Plan (ลำดับทำแนะนำ)

| Step | งาน | ประมาณการ | Done Criteria |
| :---: | :--- | :---: | :--- |
| **1** | **Diegetic Audio Filler** ใน `soundscape.ts` + ผูก `GameStage.tsx` | เล็ก (S) | กดส่งคำพูดแล้วมีเสียงตอบสนองภายใน `<100ms` และ fade ออกทันทีเมื่อ segment 0 เริ่ม |
| **2** | **Voice-First / Dead Air Mode** (`options.ts` + `StageActionBar.tsx` + `TurnProcessingBeat.tsx`) | กลาง (M) | เปิดโหมดพูดล้วนแล้วซ่อนปุ่มช้อยส์, มีตัวเตือน Dead Air เมื่อเงียบเกินกำหนด, ปิดโหมดแล้วกลับเป็นปกติ |
| **3** | **Player Voice Echo** (`useVoiceInput.ts` RAM buffer + `soundscape.ts` DSP playback) | กลาง (M) | อัดเสียงเฉพาะใน RAM, เปิดย้อนผ่าน `haunted_tape`/`phone_call` ได้ 1 ครั้งเมื่อ `tension >= 70`, ไม่ส่งไฟล์ขึ้นเซิร์ฟเวอร์ |
| **4** | **Phase 2 (Optional):** ตอนใหม่แนว Call-in / Live Chat Ticker | กลาง–ใหญ่ (M–L) | เล่นจบได้ครบทุก path, ผ่าน `npm run test:story`, สตรีมเล่นได้ลื่นใน 9–12 นาที |

---

## 6. Verification Checklist (ก่อนเปิด PR)
- `npx tsc --noEmit`
- `npm run lint`
- `npm test`
- `npm run test:story`
- `npm run build`
- ทดสอบเล่นจริงบนมือถือ (`375×667`) และเดสก์ท็อป (ทั้งมีไมค์และไม่มีไมค์)
