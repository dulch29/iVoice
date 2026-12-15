<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project Governance (`Single-PM + Sub-Agent Hybrid`)

1. **ลำดับอ่านตอนเริ่ม Session**: `AGENTS.md` → [Context/Rules.md](Context/Rules.md) → [Context/Status.md](Context/Status.md)
   - เมื่อเข้างานโค้ดหรือสถาปัตยกรรม ให้อ่าน [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) และ query `graphify-out/` (`graphify-out/GRAPH_REPORT.md`) ก่อนค้นกว้างทั้ง repo
2. **กติกาอนุมัติก่อนเริ่มงาน**: ห้ามเริ่มฟีเจอร์ใหม่หรือหยิบงานจาก TODO/แผนเก่า (`tasks/`, `docs/superpowers/`, `Context/quests/`) มาทำเองโดยไม่ได้รับอนุมัติจากผู้ใช้
3. **กติกาการสื่อสาร**: ใช้ภาษาไทย เรียกตัวเองว่า "ฉัน" เรียกผู้ใช้ว่า "คุณ" ไม่ใส่ "ครับ/ค่ะ" ตอบกระชับตรงประเด็น อ่านรอบเดียวเข้าใจ (สรุป: สิ่งที่เปลี่ยน, การตัดสินใจ, ผลตรวจจริง, next action)
4. **Push / Deploy / External Gate**: ห้าม `git push`, deploy production, แก้/ปิด issue ภายนอก, หรือเรียก API จริงที่มีค่าใช้จ่าย/ผลข้างเคียง (เช่น `npm run generate:sfx`, ElevenLabs, Gemini, Vercel Blob production) จนกว่าผู้ใช้จะสั่งอนุญาต
5. **การติดตามงาน**: ใช้ไฟล์ใน repo เป็นหลัก (`Context/Status.md`, `Context/Edit-Log.md`, และ `Context/quests/` เฉพาะงานใหญ่ข้ามวัน/ข้ามระบบ) — ไม่ใช้ issue tracker ภายนอก

