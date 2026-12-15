# Rules — Single-PM + Sub-Agent Hybrid

## 1. แชทเดียวจบ (`PM` Single Chat)
- `PM` เป็นช่องทางเดียวที่สื่อสารกับผู้ใช้
- Sub-Agent ทุกตัวรายงานผลกลับ `PM` เท่านั้น ห้ามถามผู้ใช้โดยตรง

## 2. การแตกงานคุม Context
- **สำรวจหลายไฟล์ / ไล่สถาปัตยกรรม** → ส่ง `researcher` ([Context/agents/researcher.md](agents/researcher.md), read-only) ไล่ดูแล้วสรุปกลับ
- **งานเล็ก** (1–2 จุด / เอกสาร / ปรับค่า) → `PM` ทำตรงได้เลย
- **งานกลาง–ใหญ่** (หลายไฟล์ / ฟีเจอร์ / แก้บั๊กซับซ้อน) → ส่ง `developer` ([Context/agents/developer.md](agents/developer.md)) หรือ `designer` ([Context/agents/designer.md](agents/designer.md)) ทำใน workspace แยก แล้วส่ง `qa` ([Context/agents/qa.md](agents/qa.md)) ตรวจผลก่อนสรุปส่งผู้ใช้

## 3. แนวคิดการทำงาน
- แสดงแผนสั้นๆ ให้ชัดเจนก่อนลงมือแก้โค้ดเสมอ
- ยึดหลักแก้ให้น้อยสุดตรงจุด ไม่ over-engineer และไม่แก้ไฟล์นอกขอบเขตงาน
- คง line ending เดิมของไฟล์ (`CRLF` สำหรับไฟล์โปรเจกต์บน Windows)

## 4. Verification Gate
- รันตรวจจริงตามขอบเขตหลังการแก้ไขล่าสุดทุกครั้ง:
  - Typecheck: `npx tsc --noEmit`
  - Lint: `npm run lint`
  - Unit tests: `npm test`
  - Story integrity: `npm run test:story`
  - Build: `npm run build`
  - E2E (เมื่อแก้ flow UI หลัก): `npm run test:e2e`
- หากมี emulator หรือเครื่องทดสอบต่ออยู่ ให้ติดตั้งทับเพื่อตรวจโดยไม่ล้างข้อมูลเดิม
- จบงานทุกครั้งด้วยสถานะ **"พร้อมให้ผู้ใช้ตรวจ"** (ห้าม `git commit` หรือ `git push` เอง เว้นแต่ผู้ใช้สั่ง)

## 5. ข้อห้ามเด็ดขาด
- ห้ามเก็บหรือพิมพ์ secret, token, API key, หรือ password ลงในโค้ด เอกสาร หรือ log
- ห้าม login แทนผู้ใช้
- ห้ามลบไฟล์ถาวร — ให้ย้ายไปเก็บใน `Context/archive/` แทน
- งานภาพ/เสียง/asset ที่มีต้นทุนสูง ให้วางร่างตัวอย่างใน `output/` ให้ผู้ใช้ตรวจก่อนสั่งสร้างจริง
- หาก context window เกิน ~60% ให้สรุปสถานะล่าสุดลง [Status.md](Status.md) แล้วขอขึ้น session ใหม่

## 6. การติดตามงาน (Repo-First)
- งานเล็กที่จบในรอบเดียวไม่ต้องสร้างไฟล์ Quest เพื่อไม่ให้ซ้ำซ้อน
- งานใหญ่ข้ามวัน / ข้ามระบบ / Deploy ให้สร้าง Quest ใน `Context/quests/` และย้ายไป `Context/archive/quests/` เมื่อปิดงาน
- บันทึกเฉพาะงานที่เปลี่ยนพฤติกรรมหรือระบบจริงลง [Edit-Log.md](Edit-Log.md)
