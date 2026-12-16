# Project Status

- **อัปเดตล่าสุด:** 2026-12-16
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

## ผล Baseline Check ล่าสุด (2026-12-16)
- `npx tsc --noEmit` — ผ่าน (exit `0`)
- `npm run lint` — ผ่าน (exit `0`)
- `npm test` — ผ่าน (exit `0`, `28` test files / `283` tests)
- `npm run test:story` — ผ่าน (exit `0`, `3` paths: `ending_release`, `ending_no_shadow`, `ending_same_tape`)
- `npm run build` — ผ่าน (exit `0`)
- `npm run test:e2e` — ผ่าน (exit `0`, `13/13` tests)

## ข้อจำกัดและข้อควรระวัง
- Next.js 16 มี breaking changes จากเวอร์ชันเก่า — ต้องเช็ก `node_modules/next/dist/docs/` ก่อนแก้ routing/API/config
- ห้ามเรียก API จริงที่มีค่าใช้จ่าย/ผลข้างเคียง (ElevenLabs, Gemini, Vercel Blob, `generate:sfx`) หรือ `git push` / deploy production โดยไม่ได้รับอนุญาต
- มาตรฐาน line ending ของ repo: `CRLF`

## งานค้าง / Next Action
- **P0 (`5c6369c`), P1 (`fa75563`), P2 (`561365d`), Strict Polish (`3142cee`), E2E (`babc003`), Graph (`8cd16ed`), Mobile `375×667` (`da73bda`) เสร็จแล้ว**
- **V3 Redesign เฟส 1 (Film Noir Tokens + Classic Title Screen) เสร็จแล้ว (รอผู้ใช้ตรวจ/สั่ง commit):**
  - ปรับโทเคนสี Film Noir (`#060607`, `#E8E4DC`, `#8C877E`, `#9E1B1B`) + ฟอนต์ Serif (`Cormorant_Garamond`, `Noto_Serif_Thai`) + ปุ่มขอบคม `rounded-[2px]` ([layout.tsx](../src/app/layout.tsx), [globals.css](../src/app/globals.css), [button.tsx](../src/components/ui/button.tsx), [ivoice.md](../.agent/rules/ivoice.md))
  - Redesign & Polish [StartScreen.tsx](../src/components/StartScreen.tsx) และ [VisualModeToggle.tsx](../src/components/stage/VisualModeToggle.tsx) (`variant="minimal"`): Desktop แยกน้ำหนักซ้าย (`iVoice` + เมนู 3 ข้อ) / ขวา (`TAPE 01/05` + `‹ ›` + ข้อมูลตอน) พร้อมแถบฐานเต็มความกว้าง + เปิดแสงภาพฉากให้เห็นชัด, Mobile `375×667` จบใน 1 จอ `0` overflow, คงทุกฟังก์ชันเดิมครบ
  - ข้อสังเกตจาก QA (pre-existing): หากรอบผู้เล่นสลับไปเลือก `TAPE 02` แล้วกด reload หน้าเว็บทันที มี React hydration mismatch `#418` 1 ครั้งจาก `useState` ที่อ่าน `sessionStorage` ทันทีตอน client render
- **รออนุมัติรอบถัดไป:** ลุยต่อ **V3 เฟส 2 (`Solo Cinema Stage + Diegetic Pause Overlay`)** และ **เฟส 3 (`Co-op Radio + Modals`)**
