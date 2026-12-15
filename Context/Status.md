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
- **P0 เสร็จแล้ว** (`5c6369c`): Volume Popover stacking & slider focus ring, Mobile CTA height `48px`, Co-op E2E `TurnProcessingBeat`, `CaseTapeSummary` alert tokens, `PasscodePrompt` PTT guard
- **P1 เสร็จแล้ว (รอผู้ใช้ตรวจ/สั่ง commit):** โหมดเสียงล้วน + sticky bottom action bar, `MinimalMinimap` contrast (`fontSize 10` / `#a1a1aa`) & `companionName`, modal/drawer focus trap & restore focus ([focus-trap.ts](../src/lib/a11y/focus-trap.ts)), `TypewriterSubtitle` `aria-live="polite"` บน `sr-only`, `motion-reduce:animate-none`, touch target `>= 44px`, และ `#sdk-story` `<select>` + `color-scheme: dark`
- **รออนุมัติรอบถัดไป:** P2 Polish (mobile safe-area, truncation/wrapping, visual token consistency) และข้อขัดกติกา [ivoice.md](../.agent/rules/ivoice.md) หากต้องการปรับ
