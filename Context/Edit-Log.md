# Edit Log

> บันทึกเฉพาะงานที่เปลี่ยนพฤติกรรม ระบบ หรือโครงสร้างหลักของโปรเจกต์ เก็บล่าสุด ~10 รายการ รายการเก่าให้ archive รายเดือนไปที่ `Context/archive/edit-log-YYYY-MM.md`

| วันที่ | ขอบเขต | สรุปการเปลี่ยนแปลง | อ้างอิง / ผลตรวจ |
| --- | --- | --- | --- |
| 2026-12-15 | E2E Coverage Expansion | เพิ่ม `tests/e2e/coverage.spec.ts` (`5` เคส, zero paid API): Custom Episode Studio, Driving Mode (`SpeechRecognition` mock), `/sdk` Playground, Volume Popover non-occlusion + `StageHeader` guard, Notes Drawer focus trap/restore | `tsc`, `lint`, `vitest` (`265` tests), `test:e2e` (`13/13`) ผ่านครบ |
| 2026-12-15 | Strict Design Polish | ลบ `progressbar`/pill badges ใน `StageHeader` เหลือ hairline `border-b` + inline monospace, ปรับ choice เป็น quiet `border-l-2` (`button.tsx`), และคุมโทน Zinc + Crimson ทั่วแอป (`ivoice.md`) | `tsc`, `lint`, `vitest` (`265` tests), `test:story`, `build`, `test:e2e` (`8/8`) + Live QA ผ่านครบ |
| 2026-12-15 | Frontend P2 Polish | เพิ่ม iOS safe-area, จำกัด list ใน `MultiplayerLobby`, responsive summary grid, แก้ตัดคำใน `StorySelector`/`CustomEpisodeStudio`/`MinimalMinimap` (`maxLen 18` + `<title>`), รวม token `bg-card`/`bg-background`/`bg-accent`, switch `rounded-full`, `role="alert"` และ cleanup copy timers | `tsc`, `lint`, `vitest` (`265` tests), `test:story`, `build`, `test:e2e` (`8/8`) + Live QA ผ่านครบ |
| 2026-12-15 | Frontend P1 Fix | ปรับโหมดเสียงล้วน + sticky bottom Voice/Input bar (`StageActionBar`, `WaveformVisualizer`), Minimap contrast & `companionName`, modal/drawer focus trap (`focus-trap.ts`), `TypewriterSubtitle` `sr-only` live region, touch targets `>= 44px`, `color-scheme: dark` & `/sdk` `<select>` | `tsc`, `lint`, `vitest` (`265` tests), `test:story`, `build`, `test:e2e` (`8/8`) + Live QA ผ่านครบ |
| 2026-12-15 | Frontend P0 Fix | แก้ Volume Popover `z-30` + slider focus ring (`StageHeader`), CTA มือถือ `48px` (`StartScreen`), Co-op E2E assertion (`smoke.spec.ts`), error alert tokens (`CaseTapeSummary`), และปิด Spacebar PTT หลัง `PasscodePrompt` | `tsc`, `lint`, `vitest` (`265` tests), `test:story`, `build`, `test:e2e` (`8/8`) ผ่านครบ |
| 2026-12-15 | Governance / Setup | ตั้งค่าระบบ Single-PM + Sub-Agent Hybrid (`AGENTS.md`, `Context/Rules.md`, `Context/agents/*`, `Context/Status.md`, `Context/quests/`) โดยใช้ไฟล์ใน repo เป็นตัวติดตามงาน | `tsc`, `lint`, `vitest` (24 files / 224 tests), `test:story` ผ่านครบ |
