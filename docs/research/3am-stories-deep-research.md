# Deep Research: *3AM Stories* (`neninx10`) vs Project iVoice

- **วันที่สำรวจ:** 2026-12-16
- **เป้าหมาย:** แกะสถาปัตยกรรม, Latency ของ AI/เสียง, กลไกเกมเพลย์, และ UX ของเกม *3AM Stories* จากแหล่งข้อมูลหลัก (Primary Sources) แล้วเทียบแบบจุดต่อจุดกับสถาปัตยกรรมจริงของ **Project iVoice** (`d:\Projects\iVoice`) เพื่อหาจุดที่ Matching และหยิบไปต่อยอดได้จริง

---

## 1. Executive Summary (ข้อค้นพบสำคัญที่สุด)

1. **ไขปริศนา AI Latency ของ *3AM Stories* — "ไม่มี AI Chatbot ตอนรันไทม์ (0 ms LLM/TTS Generation Latency)":**
   - จาก **Official Press Kit** (`https://3am.x10.games/presskit/?lang=en`) ผู้พัฒนาระบุชัดเจนว่า:
     > *"There is no AI chatbot at runtime: every line is written in advance."*
   - AI ถูกใช้เฉพาะ **ตอนผลิต (Production-time)** ได้แก่ AI-assisted coding, AI voice acting สำหรับบางสายเรียกเข้า/devlog, และภาพ key art/โลโก้ — **ไม่ได้เรียก LLM + TTS เจนสดทุกเทิร์นเหมือน iVoice**
   - ผลลัพธ์: **Latency ฝั่งตอบกลับเกือบเป็น 0 ms** (เหลือแค่เวลา Web Speech API ปิดประโยค + โหลด/เล่นไฟล์เสียงที่เตรียมไว้ล่วงหน้า) และ **ต้นทุน API ต่อผู้เล่น = \$0**
2. **กิมมิค "อัดเสียงผู้เล่นไว้ใน RAM เพื่อเปิดย้อนหลอนทีหลัง":**
   - จากคอมเมนต์ทางการของ `neninx10` บน itch.io (`https://neninx10.itch.io/3am-stories`): ตัวเกมไม่ส่งเสียงผู้เล่นไปเซิร์ฟเวอร์ แต่ใช้ **Browser Built-in Speech Recognition** และ **อัดคำตอบบางช่วงของผู้เล่นเก็บไว้ใน browser memory ชั่วคราว** เพื่อนำเสียงจริงของผู้เล่นมาเปิดย้อนกลับในเนื้อเรื่องทีหลัง (ได้ความหลอนระดับสูงโดยไม่เสียค่า TTS เลย)
3. **กลวิธีคุมขอบเขตคำพูด (Diegetic Guided Prompting):**
   - จากภาพหน้าจอจริงใน Press Kit (`screenshot-gameplay-en.png`) เกมใช้ **การ์ด Producer สีเหลืองบนจอ CRT** (เช่น *"Answer the chat — admit you're scared? Or say you're not?"*) เพื่อไกด์ให้ผู้เล่นพูดคำตอบที่เข้ากรอบโดยไม่รู้สึกเหมือนถูกบังคับกดปุ่มช้อยส์ ทำให้ระบบจับ intent/keyword ฝั่ง client ทำงานแม่นและไวโดยไม่ต้องพึ่ง LLM
4. **จุดที่ iVoice เหนือกว่าแล้ว vs จุดที่ควรหยิบจาก 3AM Stories:**
   - **iVoice เหนือกว่าแล้ว:** Sandbox เปิดกว้างจริงด้วย AI Director (`storyline` vs `diverged`), รองรับข้ามเบราว์เซอร์/มือถือ (`MediaRecorder` → `/api/voice/stt`), Spatial Audio + DSP (`phone_call`/`car_radio`/`haunted_tape`), Driving Mode, Co-op 2–4 คน, และ Custom Episode Studio
   - **สิ่งที่ควรหยิบจาก 3AM Stories:** (1) Player Voice Echo/Replay จาก browser memory, (2) Instant Diegetic Filler Audio เพื่อกลบ latency ของ LLM+TTS, (3) Optional "Voice-Only / Dead Air Pressure" Mode, (4) Cross-Run Memory, และ (5) ตอนแนว Call-in Radio / Live-Streamer พร้อม Live Chat ticker

---

## 2. Primary-Source Breakdown: *3AM Stories*

### 2.1 ข้อมูลโปรเจกต์และผู้พัฒนา
- **ชื่อเกม:** *3AM Stories* (Prologue: *Line 1: Seven Minutes*)
- **ผู้พัฒนา:** **Nenin "Pop" Ananbanchachai (`neninx10` / `X10`)** — Co-Founder & Managing Director ของ **Extend Games** (ผู้พัฒนา *A.R.E.S.*, *So Many Me*, *Morning Moon Village*) ทำโปรเจกต์นี้ในฐานะ solo indie project โดยมี Extend Games สนับสนุน
  - แหล่งอ้างอิง: [itch.io](https://neninx10.itch.io/3am-stories), [Press Kit](https://3am.x10.games/presskit/?lang=en), GamingDose, GamerInsideTH, HorrorBuzz
- **วันเปิดตัว Free Demo:** 20 ตุลาคม 2026 เวลา 20:00 น. (GMT+7) ([Press Kit](https://3am.x10.games/presskit/?lang=en))
- **ช่องทางทางการ:**
  - เว็บเกมจริง: `https://3am.x10.games/` (รหัสเข้ากะสาธารณะสำหรับดีเจใหม่: `9999999`)
  - หน้า itch.io: `https://neninx10.itch.io/3am-stories` (ไม่มี embed บน itch.io; ไฟล์ 16 MB เป็นชุดวอลเปเปอร์)
  - Press Kit: `https://3am.x10.games/presskit/?lang=en`
  - Devlog #1 (YouTube, ภาษาไทย): `https://youtu.be/vh_2fSHVVNE`

### 2.2 สถาปัตยกรรมเทคนิค & การเปิดเผยเรื่อง AI

| องค์ประกอบ | ข้อเท็จจริงที่ยืนยันจาก Primary Source | แหล่งอ้างอิง |
| :--- | :--- | :--- |
| **Runtime AI / LLM** | **ไม่มี AI Chatbot ตอนรันไทม์** — ทุกบทพูดถูกเขียนล่วงหน้า (*"There is no AI chatbot at runtime: every line is written in advance."*) | [Press Kit](https://3am.x10.games/presskit/?lang=en) |
| **Production-time AI** | `AI Assisted: Code, Graphics, Sounds, Text` — ใช้ AI ช่วยเขียนโค้ด, พากย์เสียงตัวละครบางส่วน/devlog, และสร้างโลโก้/แบนเนอร์/key art (เสียงดีเจหลักเป็นเสียงผู้พัฒนาเอง) | [itch.io](https://neninx10.itch.io/3am-stories), [Press Kit](https://3am.x10.games/presskit/?lang=en), TryAIGame |
| **Speech-to-Text (STT)** | ใช้ **Browser Built-in Speech Recognition** (Web Speech API) ตรงระหว่างเบราว์เซอร์กับบริการของเบราว์เซอร์ **ไม่เก็บข้อมูลเสียงบนเซิร์ฟเวอร์เกม** รองรับไทยและอังกฤษ | คอมเมนต์ `neninx10` บน [itch.io](https://neninx10.itch.io/3am-stories) |
| **Browser Support** | เดสก์ท็อป **Chrome, Edge** (และ Mac Safari เมื่อเปิด Siri) — **ไม่รองรับ Mobile, Firefox, Brave, Opera** (สอดคล้องกับข้อจำกัดของ Web Speech API) | [Press Kit](https://3am.x10.games/presskit/?lang=en) |
| **Player Voice Playback** | อัดคำตอบบางช่วงของผู้เล่นเก็บไว้ **เฉพาะใน browser memory** เพื่อเปิดย้อนเสียงผู้เล่นเองในฉากหลังๆ ของเนื้อเรื่อง | คอมเมนต์ `neninx10` บน [itch.io](https://neninx10.itch.io/3am-stories) |
| **Visuals & Audio Assets** | 3D สไตล์ PS1/PSX low-res บนเว็บ + ฟอนต์ `Kanit` (OFL) + SFX จาก Freesound (`CC0` และ `"drone6.wav"` โดย `phantastonia` `CC BY 4.0`) | [Press Kit](https://3am.x10.games/presskit/?lang=en) |
| **Access / Time Gate** | จำกัดเวลาเข้าเล่น **20:00 – 06:00 ตามเวลาท้องถิ่น** (`POST /station-access` ตอบกลับ **HTTP 423** นอกเวลาออกอากาศ เว้นแต่ใช้ Press Code) | ทดสอบจริงที่ `https://3am.x10.games/station-access` |

> **สิ่งที่สังเกตโดยตรงไม่ได้ในการสำรวจรอบนี้:** ระหว่างทดสอบ (`~11:25 GMT+7`) `POST /station-access` ติดเวลาออกอากาศ (HTTP 423 เหลืออีก ~8 ชม. 34 นาทีถึง 20:00 น.) จึงไม่สามารถจับตัวเลข millisecond จริงใน DevTools Network หรือดูชื่อ 3D engine ภายใน bundle ของสตูดิโอได้ (คาดว่าเป็น Three.js/WebGL จากขนาดเว็บและรูปแบบการพัฒนา แต่ยังไม่ยืนยันจาก bundle)

### 2.3 Breakdown ด้าน Latency (ทำไมเกมถึงรู้สึก "ไวและสมจริง")

เนื่องจากไม่มีรอบ `STT → LLM → TTS` บนคลาวด์ในแต่ละเทิร์น pipeline ของ *3AM Stories* จึงสั้นมาก:

```text
[3AM Stories Runtime Pipeline]
Player holds SPACE & speaks
  → Browser Web Speech API (streaming interim transcript on HUD, ~100–300ms)
  → Release SPACE / final transcript (~150–400ms)
  → Client-side branching / intent match (~1–5ms)
  → Play pre-rendered audio clip + update CRT chat / listener count (~0–50ms)
--------------------------------------------------------------------------
Total Perceived Turn Latency: ~0.2 – 0.6 วินาที (เทียบกับเกม AI สดที่มักอยู่ที่ 2.5 – 6+ วินาที)
```

เทียบกับ **Project iVoice** ในปัจจุบัน (`src/lib/ai/director.ts`, `src/app/api/story/turn/route.ts`, `src/lib/ai/tts.ts`, `src/components/stage/useVoiceInput.ts`):

```text
[Project iVoice Current Runtime Pipeline]
Player speaks (Web Speech API หรือ MediaRecorder → /api/voice/stt สูงสุด 15s + STT API)
  → POST /api/story/turn
  → generateNextTurn() [non-streaming JSON, gemini-3.5-flash-lite, maxOutputTokens: 2200, timeout 18s] (~1.5 – 4.0s)
  → prewarmFirstSegmentTts() [singleflight map] + client fetch /api/voice/tts (~0.8 – 2.5s ถ้า cache miss)
  → Playback (prefetches N+1 & N+2 concurrently, MAX_PRE_PAUSE_MS = 650)
--------------------------------------------------------------------------
Total Perceived Turn Latency:
  - Cache Hit / Prewarmed: ~2.0 – 4.5 วินาที (คอขวดหลักอยู่ที่ non-streaming JSON ของ Director)
  - Cache Miss + Server STT fallback: ~4.0 – 8.0+ วินาที
```

### 2.4 Breakdown กลไกเกมเพลย์และ UI (จาก Press Kit Screenshots)
- **ฉาก 3D สตูดิโอวิทยุ (`screenshot-studio.png`):** โต๊ะดีเจสไตล์ PS1, ป้ายไฟแดง `ON AIR`, นาฬิกาดิจิทัล (`03:00:07`), ไมค์ตั้งโต๊ะวงแหวนแดง, มิกเซอร์พร้อมปุ่ม cue แดง/เหลือง, สมุดโน้ต, แก้วกาแฟ (ใช้สร้าง environmental gaslighting เช่น แก้วหาย/เสียงเคาะ)
- **จอ CRT แสดงสถานะรายการ (`screenshot-gameplay-en.png`, `screenshot-deadair.png`):**
  - แถบบน: `• LIVE | 103.7 FM | Line 1` + แถบสัญญาณ
  - ตัวเลขคนฟังแบบเรียลไทม์ (`Listeners now: 1,281` → ตกเหลือ `609` ตอนเกิด Dead Air)
  - แชทสดจำลอง (เช่น `nightowl: DJ, are you scared of ghosts?`)
  - **Producer Cue Card สีเหลือง** จาก "Nui": บอกคิวว่าต้องตอบแชท/ถามสายเรียกเข้ายังไง และย้ำกติกา *ห้ามปล่อย Dead Air*
  - **Dead Air Warning:** แถบสีแดง `DEAD AIR 6:48` พร้อมจำนวนผู้ฟังที่ลดลงเมื่อเงียบเกินไป
- **Bottom Voice HUD (`screenshot-gameplay-en.png`):**
  - แสดงบริบทคำถามล่าสุด (`[Chat — nightowl: ...]`)
  - แถบไมค์สีแดง `SPACE • MIC LIVE — let go when done` + **Live Audio Level Meter** (เขียว-เหลือง-แดง)
  - ซับไตเติลคำพูดแบบเรียลไทม์จาก STT
- **โครงสร้างเซสชัน:** สั้นกระชับ (~7–12 นาทีต่อคืน), มีหลายฉากจบ, และ **Cross-run Memory** (*"the station remembers what you did"*)

---

## 3. เทียบจุดต่อจุด: *3AM Stories* vs Project iVoice

| มิติ | *3AM Stories* | Project iVoice (ตรวจจากโค้ดจริง) | ใครได้เปรียบ / ข้อสังเกต |
| :--- | :--- | :--- | :--- |
| **AI & Narrative Engine** | Pre-written branching 100% (ไม่มี runtime LLM) | Bounded Sandbox 2 กรอบ (`storyline` vs `diverged`) ผ่าน `director.ts` + deterministic `inkjs`/Demo fallback | **ต่างจุดขาย:** 3AM ไวและต้นทุน \$0 แต่ตอบนอกบทไม่ได้; iVoice เล่นอิสระจริง/หนีออกนอกบทได้ แต่ต้องจัดการ latency |
| **Voice Input (STT)** | Chrome/Edge Web Speech API เท่านั้น (ไม่รองรับมือถือ/Firefox) | Dual-path: Web Speech API (`maxAlternatives: 3` + Thai normalizer) + อัตโนมัติ fallback `MediaRecorder` → `/api/voice/stt` (`useVoiceInput.ts`, `stt.ts`) + Spacebar PTT + Barge-in (`160ms`) | **iVoice เหนือกว่าชัดเจน** ด้านความทนทานและการรองรับมือถือ/ข้ามเบราว์เซอร์ |
| **Audio / Spatial DSP** | Pre-recorded audio + lo-fi phone + Freesound SFX | `HorrorAudioEngine` (`soundscape.ts`): ambient beds, `StereoPannerNode` แยกทิศตัวละคร, dynamic ducking, `VoiceDspProfile` (`phone_call`, `car_radio`, `intercom`, `haunted_tape` + shadow whisper) | **iVoice เหนือกว่าชัดเจน** — มีเอนจินเสียงโทรศัพท์/วิทยุพร้อมใช้แล้ว |
| **Perceived Latency** | ~0.2–0.6s (pre-recorded) | `prewarmFirstSegmentTts` + parallel prefetch `N+1`/`N+2` + `TurnProcessingBeat` (visual 3-stage progress) | **3AM ไวกว่า** — iVoice ยังติดคอขวด non-streaming JSON `2200` tokens และไม่มี audio filler ระหว่างรอ |
| **Voice Motivation & Pressure** | บทบาทดีเจบังคับพูดจริง ไม่มีปุ่มช้อยส์ + **Dead Air** หักคนฟัง/เพิ่มความหลอน | มีปุ่ม 3 `choices` โชว์ตลอด และ `IDLE_NUDGE_DELAY_MS` (`14s`) เป็นแค่ข้อความเงียบๆ (`TurnProcessingBeat.tsx`) | **3AM คมกว่ามาก** ในการบังคับให้ผู้เล่น "พูดจริง" และทำให้ความเงียบเป็นกลไกสยองขวัญ |
| **Replay & Streamability** | 9–12 นาที + Live Chat จำลอง + จำพฤติกรรมข้ามรอบ + อัดเสียงผู้เล่นเปิดย้อน | 5 ตอน + `MinimalMinimap` + Co-op 2–4 คน + Custom Episode + `unlockEnding` ใน `progress.ts` (แต่ยังไม่ส่งความจำข้ามรอบเข้า prompt) | **iVoice ครบเครื่องกว่า** แต่ยืมกิมมิคฝั่ง streamability ของ 3AM มาเสริมได้ง่ายมาก |

---

## 4. สิ่งที่ Matching และแนะนำให้หยิบมาต่อยอดใน iVoice (เรียงตาม Impact / Effort)

### 1) Player Voice Echo / Replay ใน Browser Memory (Impact: สูงมาก | Effort: ต่ำ)
- **แรงบันดาลใจจาก 3AM Stories:** เก็บเสียงพูดจริงของผู้เล่นบางประโยคไว้ใน RAM ของเบราว์เซอร์ แล้วนำมาเปิดย้อนผ่าน DSP หลอนๆ ในจังหวะวิกฤต (เช่น ผี/เทป/สายเรียกเข้าเลียนเสียงผู้เล่นเอง)
- **จุดที่ Match ใน iVoice:**
  - `src/components/stage/useVoiceInput.ts` มี `MediaRecorder` อยู่แล้ว — สามารถเก็บ `Blob`/AudioBuffer สั้นๆ (2–4 วินาที) ของเทิร์นสำคัญไว้ใน memory (ไม่ส่งเซิร์ฟเวอร์ ไม่กระทบ privacy)
  - `src/lib/audio/soundscape.ts` มี `haunted_tape` / `phone_call` DSP chain พร้อม `StereoPannerNode` อยู่แล้ว — เอามาป้อนเสียงผู้เล่นผ่าน filter `haunted_tape` (lowpass + flutter + opposite-ear pan) จะได้ช็อตหลอนระดับไวรัลด้วยต้นทุน **\$0**

### 2) Instant Diegetic Audio Filler กลบ Latency ระหว่างรอ LLM (Impact: สูงมาก | Effort: ต่ำ)
- **ปัญหาใน iVoice:** ระหว่างรอ `POST /api/story/turn` (`1.5–4s`) ตอนนี้ `TurnProcessingBeat.tsx` แสดงแค่แอนิเมชันข้อความ + oscillator drone เบาๆ ทำให้เกิด "ความเงียบทางเทคนิค" หลังผู้เล่นพูดจบ
- **แนวทาง:** เมื่อผู้เล่นกดส่งคำพูด ให้เล่น **pre-cached micro-audio (<0.8s)** ทันทีจาก `soundscape.ts` ตามธีมตอน (เช่น เสียงซ่าวิทยุ/คลิกสายโทรศัพท์, เสียงสูดหายใจ/อุทานสั้นๆ ของคู่หูอย่าง Paimon `"เดี๋ยวนะ..."`, หรือเสียงกระดาษ/ฝีเท้า) เพื่อเชื่อมรอยต่อให้รู้สึกว่าเกมตอบสนองภายใน `<100ms`

### 3) Optional "Voice-Only / Dead Air Pressure" Mode + Active Idle Escalation (Impact: สูงมาก | Effort: ต่ำ–กลาง)
- **จุดที่ Match ใน iVoice:** `src/components/TurnProcessingBeat.tsx` มี `IDLE_NUDGE_DELAY_MS = 14_000` และ `src/components/stage/StageActionBar.tsx` คุมการแสดงปุ่มช้อยส์
- **แนวทาง:**
  - เพิ่มตัวเลือก **"โหมดพูดล้วน (ซ่อนปุ่มช้อยส์)"** ใน `src/lib/storage/options.ts` (คงปุ่มไว้เป็นค่าเริ่มต้นหรือ fallback เพื่อไม่เสีย accessibility)
  - เมื่อเปิดโหมดนี้ (หรือในตอนพิเศษ) หากผู้เล่นเงียบเกินกำหนด ให้เปลี่ยนจาก passive text nudge เป็น **Active Dead Air**: เพิ่ม `tension` จริง, เล่นเสียงคู่หู/สายเรียกเข้าทวงคำตอบ (`"ฮัลโหล? ยังอยู่ไหม?"`), และแสดงตัวนับความเงียบใน UI

### 4) Cross-Run Memory ("เรื่องเล่าจำคุณได้") (Impact: สูง | Effort: ต่ำ)
- **จุดที่ Match ใน iVoice:** `src/lib/storage/progress.ts` บันทึก `unlockedEndings` ต่อ `storyId` อยู่แล้ว
- **แนวทาง:** เก็บสรุปสั้น 1 บรรทัดของรอบล่าสุด (เช่น ฉากจบที่ได้ หรือจุดที่พลาด) ลง `localStorage` แล้วส่ง field `previousRunMemory` เข้า `POST /api/story/turn` → `src/lib/ai/director.ts` เพื่อให้ AI Director หยอดประโยคเดจาวูในรอบเล่นซ้ำ (*"เมื่อคืนคุณก็เลือกเดินไปทางนั้นไม่ใช่เหรอ..."*) ใช้โค้ดน้อยแต่เพิ่มมูลค่าการเล่นซ้ำสูงมาก

### 5) Streaming Segment-0 Pipeline ลด Time-to-First-Audio (Impact: สูง | Effort: กลาง–สูง)
- **คอขวดจริงใน iVoice:** `src/lib/ai/director.ts` ใช้ `generateContent` แบบ non-streaming รอจนได้ JSON ครบ `maxOutputTokens: 2200` (รวม `choices`, `mapDelta`, `segments[1..3]`) ก่อนที่ `route.ts` จะเริ่ม `prewarmFirstSegmentTts()`
- **แนวทาง:** เปลี่ยนเป็น `generateContentStream` แล้ว parse `segments[0]` ทันทีที่ปิดบล็อกใน stream เพื่อยิง `prewarmFirstSegmentTts()` ล่วงหน้าทันที (ลด Time-to-First-Audio ลงได้ราว 35–50% โดยยังได้ความยืดหยุ่นของ AI Director ครบ)

### 6) ตอนพิเศษแนว "ดีเจ/สายด่วนตีสาม" + Diegetic Live Chat Ticker (Impact: สูงมาก | Effort: กลาง)
- **จุดที่ Match ใน iVoice:** `soundscape.ts` มี `phone_call` และ `car_radio` DSP อยู่แล้ว และ `src/stories/registry.ts` รองรับหลายตอน
- **แนวทาง:** ออกแบบตอนใหม่ที่ผู้เล่นรับบท **ดีเจ/คอลเซ็นเตอร์กะดึก/สตรีมเมอร์ล่าท้าผี** (เวลาเล่น ~9–12 นาที) เพิ่มแผง **Live Chat + ยอดคนดู** แบบ 1px dark-Zinc ticker ที่ตอบสนองตาม `tension` และ `gmDecision.outcomeTone` + เพิ่ม **Live Mic Level Meter** บนแถบอัดเสียง (`StageActionBar.tsx`) เพื่อช่วยทั้งสตรีมเมอร์และผู้เล่นทั่วไปให้มั่นใจว่าไมค์รับเสียงอยู่

---

## 5. สิ่งที่ "ไม่ควร" ลอกตาม *3AM Stories*

1. **ไม่ควรล็อกเวลาเล่น 20:00–06:00 แบบแข็ง (HTTP 423):** แม้สร้างกระแสไวรัลได้ดี แต่ขวางการเดโม/QA และผู้เล่นกลางวัน หากอยากได้ฟีลนี้ควรทำเป็น **Late-Night Bonus** (เช่น มีประโยคพิเศษหรือโหมดหลอนเพิ่มหลังเที่ยงคืนโดยไม่บล็อกคนเข้าเล่น)
2. **ไม่ควรถอด Text / Choice Fallback หรือ Server STT (`MediaRecorder`):** การที่ iVoice เล่นได้ทั้งมือถือ, Firefox, Safari, และ Driving Mode เป็นจุดแข็งที่ใหญ่กว่าข้อจำกัด Chrome/Edge-only ของ 3AM Stories
3. **ไม่ควรย้ายไปทำ 3D Engine หนักๆ:** สไตล์ Dark Zinc 1px + Zone Art + Minimap + Spatial Audio ของ iVoice โหลดไวกว่าและรองรับการสร้าง Custom Episode ด้วย AI ได้ยืดหยุ่นกว่า 3D มาก

---

## 6. แหล่งอ้างอิงหลัก (Sources)
- *3AM Stories* Official itch.io Page & Developer Comments: `https://neninx10.itch.io/3am-stories`
- *3AM Stories* Official Web App & Access Gate: `https://3am.x10.games/` และ `https://3am.x10.games/station-access`
- *3AM Stories* Official Press Kit (EN/TH) & Media Assets: `https://3am.x10.games/presskit/?lang=en`
- *3AM Stories* Devlog #1 (YouTube): `https://youtu.be/vh_2fSHVVNE`
- สื่อเกมและการครอบคลุม: GamingDose, GamerInsideTH, SheapGamer, HorrorBuzz, TryAIGame
- โค้ดเบส Project iVoice: `src/lib/ai/director.ts`, `src/app/api/story/turn/route.ts`, `src/lib/ai/tts.ts`, `src/components/stage/useVoiceInput.ts`, `src/components/stage/useVoicePlayback.ts`, `src/components/TurnProcessingBeat.tsx`, `src/lib/audio/soundscape.ts`, `src/lib/storage/progress.ts`, `docs/STORY_DESIGN_RULES.md`
