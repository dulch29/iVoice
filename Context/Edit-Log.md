# Edit Log

> บันทึกเฉพาะงานที่เปลี่ยนพฤติกรรม ระบบ หรือโครงสร้างหลักของโปรเจกต์ เก็บล่าสุด ~10 รายการ รายการเก่าให้ archive รายเดือนไปที่ `Context/archive/edit-log-YYYY-MM.md`

| วันที่ | ขอบเขต | สรุปการเปลี่ยนแปลง | อ้างอิง / ผลตรวจ |
| --- | --- | --- | --- |
| 2026-12-15 | Frontend P0 Fix | แก้ Volume Popover `z-30` + slider focus ring (`StageHeader`), CTA มือถือ `48px` (`StartScreen`), Co-op E2E assertion (`smoke.spec.ts`), error alert tokens (`CaseTapeSummary`), และปิด Spacebar PTT หลัง `PasscodePrompt` | `tsc`, `lint`, `vitest` (`265` tests), `test:story`, `build`, `test:e2e` (`8/8`) ผ่านครบ |
| 2026-12-15 | Governance / Setup | ตั้งค่าระบบ Single-PM + Sub-Agent Hybrid (`AGENTS.md`, `Context/Rules.md`, `Context/agents/*`, `Context/Status.md`, `Context/quests/`) โดยใช้ไฟล์ใน repo เป็นตัวติดตามงาน | `tsc`, `lint`, `vitest` (24 files / 224 tests), `test:story` ผ่านครบ |
