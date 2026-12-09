# Project iVoice — Game Design Brainstorm Brief (for Claude)

## 1. ภาพรวมโปรเจกต์ปัจจุบัน (Current State)
- **แนวเกม:** Thai Audio-First Interactive Thriller, Mystery & Horror Web Game (Next.js 16 + Web Audio DSP + AI Game Master + Thai TTS Cascade) เล่นได้ทั้งมือถือและคอม (Production: https://ivoice-pi.vercel.app)
- **Core Loop ปัจจุบัน:**
  1. ฟังเสียงพากย์ + SFX + บรรยากาศ (วิทยุ/เทป/ไฟดับ/Heartbeat/Intercom)
  2. ผู้เล่นตัดสินใจได้ 2 แบบ: กดเลือกตามตัวเลือกที่ระบบแนะนำ (1–3 หรือคีย์ลัด `1`–`3`) หรือพูดผ่านไมค์ / พิมพ์สั่งอิสระแบบ Freeform (AI Director ใช้กฎ Bounded Sandbox: `"Yes, And — with Cost"` + Anti-Godmoding)
  3. AI Director สร้างเหตุการณ์เทิร์นถัดไป (5 Beats, มี Crisis Countdown, Clues, WorldState: ไฟ/ประตู/ของติดตัว/สถานะตัวละคร) จนถึง 1 ใน 4–5 ฉากจบ
- **โหมดและธีมที่มีแล้วในระบบ:**
  - **โหมด:** Solo, Driving Mode (Hands-free), และ **Co-op 2–4 คน** (ส่งการกระทำพร้อมกันแบบ Blind Submit via `pendingActions` → AI ร้อยเรียงผลลัพธ์รวม → มีระบบ `selfSecretWhisper` ส่งข้อความลับเฉพาะผู้เล่นบางคนได้แล้ว)
  - **ธีมที่รองรับใน Schema & AI GM (5 ธีม):** `classic-horror`, `psychological-horror`, `mystery`, `social-thriller` (ไม่มีผี — เน้นจับผิด/หักหลัง/ปล้นพัง/ฆาตกรรม), และ `panic-comedy` (บรรยากาศหลอนจริงจังแต่ชงให้ชุลมุน โลภ หักหลังสไตล์ Lethal Company)
  - **ตอน:** 3 ตอนหลักในตัว + Custom AI Episode Generator ที่ผู้เล่นพิมพ์ธีมเองได้

## 2. ปัญหาที่อยากแก้ & ภาพสุดท้ายที่อยากได้ (Design Goal)
- ตอนนี้เกมให้ฟีล "Interactive Audio Drama" ที่ตื่นเต้นรอบแรก แต่ **Replayability ยังต่ำ** และในโหมด Co-op ทุกคนยังอยู่ฝั่งเดียวกัน 100% ทำให้ขาดความตึงเครียดระหว่างผู้เล่นด้วยกัน
- **ภาพสุดท้ายที่อยากได้:** อยากให้เกมสนุก กดดัน ระแวง ปั่นหัว และเล่นซ้ำกับเพื่อนได้เป็นสิบรอบแบบ **Werewolf / Among Us / Lethal Company / Phasmophobia / Keep Talking and Nobody Explodes** โดยใช้จุดแข็งเฉพาะตัวของ iVoice คือ **AI เป็น GM/ผู้คุมเกม + เสียง/ข้อมูลลับที่ไม่เท่ากัน (Asymmetric Audio)**

## 3. ข้อจำกัดทางเทคนิค (Real Constraints)
- เป็น Web App (2–4 คนในห้อง, อาจขยายเป็น 4–6 คนได้ในอนาคต) ไม่มี 3D Avatar หรือแผนที่เดินแบบ Among Us — **การสื่อสารทั้งหมดเกิดจาก เสียง + ข้อความ + การส่งคำสั่งลับ (Blind Submit) + การโหวต/เลือก + การคุยกันนอกจอ (Discord / นั่งวงเดียวกัน)**
- มี Latency ของ AI Director + TTS ประมาณ 3–6 วินาทีต่อเทิร์น (อยากออกแบบจังหวะเกมให้ช่วงรอนี้กลายเป็นความสนุก/ความระแวง ไม่ใช่ความน่าเบื่อ)
- ต้นทุน API จำกัด (Free-tier key pools) → ควรออกแบบระบบให้ใช้จำนวน LLM/TTS Call อย่างคุ้มค่า

## 4. โจทย์ที่อยากให้ช่วย Brainstorm (ใช้ MDA Framework, Core Loop, Social Deduction)
ช่วยออกแบบและวิจารณ์แบบ Game Designer มืออาชีพใน 4 เรื่องนี้:
1. **Core Social Deduction Mode (เช่น "Infected Tape / Werewolf Mode"):** ออกแบบกติกาเต็มรูปแบบ 1 รอบ (10–15 นาที) ตั้งแต่แจกบทบาทลับ, เงื่อนไขชนะที่ขัดแย้งกันของแต่ละฝั่ง, จังหวะการพูด/หลอก/โหวต และวิธีแก้ปัญหา "คนตายแล้วเบื่อ" (Eliminated Player Problem)
2. **Asymmetric Audio & Whisper Mechanics:** ออกแบบ 5 ลูกเล่นที่เอา "เสียงหรือข้อมูลที่แต่ละคนได้ยินไม่เหมือนกัน" (`secretWhisper` / เสียงพากย์คนละเวอร์ชัน) มาปั่นหัวผู้เล่นให้ระแวงกันเองได้จริง (และป้องกัน AI หลุดสปอยล์)
3. **Anti-Boredom & Latency Masking:** ทำยังไงให้ช่วงรอ AI/TTS 3–6 วินาทีกลายเป็นส่วนหนึ่งของความตื่นเต้น และทำให้เกมมีจังหวะ Flow ขึ้นลงชัด (Tension → Debate → Betrayal → Reveal) รวมถึงหน้า **Post-Game Reveal Timeline** ที่เฉลยว่าใครแอบทำอะไรลับหลังเพื่อน
4. **MVP Testable Slice:** ถ้าจะทดลองทำแค่ 1 ฟีเจอร์เล็กที่สุดภายใน 1 สัปดาห์เพื่อเอาไปเทสกับเพื่อน 3–4 คนแล้วรู้เลยว่า "เวิร์ก/สนุกจริง" ควรเริ่มจากอะไร และจะวัดผลความสนุกยังไง?

## 5. ธีมและโทนอารมณ์ (สำคัญ — ไม่จำกัดแค่ Pure Horror)
- ธีมเดิมเริ่มจาก Pure Horror (สยองขวัญจริงจัง) แต่เรามองว่าถ้าเป็น Horror เฉยๆ จะติดเพดาน **Fear Decay + Emotional Fatigue** และไม่สนุกพอสำหรับการชวนเพื่อนมาเล่นซ้ำ
- เราจึงเปิดระบบรองรับ `social-thriller` และ `panic-comedy` เพิ่มแล้ว อยากให้ช่วย Brainstorm ทิศทางหลักโดยเปรียบเทียบ 3 ทางเลือกนี้:
  1. **Panic Horror-Comedy (สไตล์ Lethal Company / Phasmophobia):** เสียงและบรรยากาศยังหลอนจริงจัง แต่กติกาชงให้ผู้เล่นโลภ ปั่น หักหลัง และทำอะไรชุลมุนจนกรี๊ดแล้วขำ
  2. **Non-Ghost Thriller / Social Deduction:** เช่น Murder Mystery (ฆาตกรในกลุ่ม), Chaotic Heist (ปล้นผ่านวิทยุสื่อสารที่แผนพัง), หรือ Survival Crisis (ทรัพยากร/ออกซิเจนไม่พอรอดทุกคน)
  3. **Multi-Genre Audio Party Platform ("1 ตลับ = 1 แนว/กติกา"):** แยกตลับ Solo (อินหลอน/สืบสวน) กับตลับ Party Co-op (ปั่นหัวจับผิดแบบ Werewolf + Panic Chaos)
- ช่วยฟันธงให้หน่อยว่าแนวไหนเหมาะกับจุดแข็ง **"Voice + AI GM + Asymmetric Audio"** ที่สุด และช่วยคิด **3 ไอเดีย Scenario/กติกา** ที่แค่ฟังคอนเซปต์ก็อยากชวนเพื่อนมาเปิดห้องเล่นคืนนี้เลย
