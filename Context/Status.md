# Project Status

- **อัปเดตล่าสุด:** 2026-12-15
- **Branch:** `master`
- **โปรเจกต์:** Project iVoice (`ivoice` v0.1.0) — Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `5`, Tailwind CSS `4`
- **ระบบติดตามงาน:** ไฟล์ใน repo ([Status.md](Status.md), [Edit-Log.md](Edit-Log.md), `Context/quests/` สำหรับงานใหญ่เท่านั้น; ไฟล์ใน `tasks/` เป็นประวัติเดิม ห้ามหยิบทำเองโดยไม่ได้รับอนุมัติ)

## Pointer เอกสารหลัก (Single Source of Truth)
- สถาปัตยกรรมและแผนผังโมดูล: [docs/PROJECT_CONTEXT.md](../docs/PROJECT_CONTEXT.md)
- Knowledge Graph: [graphify-out/GRAPH_REPORT.md](../graphify-out/GRAPH_REPORT.md)
- กติกา Next.js 16 local docs: `node_modules/next/dist/docs/`

## คำสั่งตรวจที่มีอยู่จริง (`package.json`)
| ขอบเขต | คำสั่ง | หมายเหตุ |
| --- | --- | --- |
| Typecheck | `npx tsc --noEmit` | ตรวจชนิดข้อมูลทั้งโปรเจกต์ |
| Lint | `npm run lint` | `eslint` |
| Unit Tests | `npm test` | `vitest run` |
| Story Integrity | `npm run test:story` | `node scripts/test-ink.mjs` |
| Production Build | `npm run build` | `next build` |
| E2E | `npm run test:e2e` | `playwright test` |
| Paid External SFX | `npm run generate:sfx` | **External Gate** — ห้ามรันเองโดยไม่อนุญาต |

## ผล Baseline Check ล่าสุด (2026-12-15)
- `npx tsc --noEmit` — ผ่าน (exit `0`)
- `npm run lint` — ผ่าน (exit `0`)
- `npm test` — ผ่าน (exit `0`, `26` test files / `265` tests)
- `npm run test:story` — ผ่าน (exit `0`, `3` paths: `ending_release`, `ending_no_shadow`, `ending_same_tape`)
- `npm run build` — ผ่าน (exit `0`)
- `npm run test:e2e` — ผ่าน (exit `0`, `8/8` tests)

## ข้อจำกัดและข้อควรระวัง
- Next.js 16 มี breaking changes จากเวอร์ชันเก่า — ต้องเช็ก `node_modules/next/dist/docs/` ก่อนแก้ routing/API/config
- ห้ามเรียก API จริงที่มีค่าใช้จ่าย/ผลข้างเคียง (ElevenLabs, Gemini, Vercel Blob, `generate:sfx`) หรือ `git push` / deploy production โดยไม่ได้รับอนุญาต
- มาตรฐาน line ending ของ repo: `CRLF`

## งานค้าง / Next Action
- **P0 เสร็จแล้ว** (`5c6369c`) | **P1 เสร็จแล้ว** (`fa75563`) | **P2 Polish เสร็จแล้ว** (`561365d`)
- **Strict Design Polish ตาม [ivoice.md](../.agent/rules/ivoice.md) เสร็จแล้ว (รอผู้ใช้ตรวจ/สั่ง commit):**
  - ลบ `role="progressbar"` และ pill badges ออกจาก [StageHeader.tsx](../src/components/stage/StageHeader.tsx) ใช้ hairline `border-b` (`border-red-900/70` เมื่อเร่งด่วน) และ inline monospace แทน
  - ปรับ `variant="choice"` ([button.tsx](../src/components/ui/button.tsx)) เป็น quiet `border-l-2` (`bg-transparent`) ให้ปุ่มไมค์แดงเด่นเป็น Primary CTA
  - รวมโทนสี UI ทั้งแอปเป็น Zinc + Crimson `#B91C1C` (ตัด `amber-*`/`emerald-*` นอกเหนือจากจุด 4 สีใน Minimap)
- **รออนุมัติรอบถัดไป:** ขยาย Playwright E2E coverage (Custom Episode Studio, Driving Mode, `/sdk` Playground, Volume Popover, Modal Focus Trap) หรือ refresh `graphify-out/`
