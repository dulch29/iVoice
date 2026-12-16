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
- `npm test` — ผ่าน (exit `0`, `28` test files / `281` tests)
- `npm run test:story` — ผ่าน (exit `0`, `3` paths: `ending_release`, `ending_no_shadow`, `ending_same_tape`)
- `npm run build` — ผ่าน (exit `0`)
- `npm run test:e2e` — ผ่าน (exit `0`, `13/13` tests)

## ข้อจำกัดและข้อควรระวัง
- Next.js 16 มี breaking changes จากเวอร์ชันเก่า — ต้องเช็ก `node_modules/next/dist/docs/` ก่อนแก้ routing/API/config
- ห้ามเรียก API จริงที่มีค่าใช้จ่าย/ผลข้างเคียง (ElevenLabs, Gemini, Vercel Blob, `generate:sfx`) หรือ `git push` / deploy production โดยไม่ได้รับอนุญาต
- มาตรฐาน line ending ของ repo: `CRLF`

## งานค้าง / Next Action
- **P0 เสร็จแล้ว** (`5c6369c`) | **P1 เสร็จแล้ว** (`fa75563`) | **P2 Polish เสร็จแล้ว** (`561365d`) | **Strict Design Polish เสร็จแล้ว** (`3142cee`) | **E2E Coverage (`13/13`) เสร็จแล้ว** (`babc003`) | **Knowledge Graph เสร็จแล้ว** (`8cd16ed`)
- **Mobile `375×667` P1 (+ P2) UX Polish เสร็จแล้ว (รอผู้ใช้ตรวจ/สั่ง commit):**
  - ลบ `sticky bottom-0` ใน [StageActionBar.tsx](../src/components/stage/StageActionBar.tsx) ให้ Choice 2–3 และ `ของติดตัว` ไม่ถูกปุ่มไมค์ทับตัดครึ่งบน `375×667`
  - ปรับ `<header>` ใน [StageHeader.tsx](../src/components/stage/StageHeader.tsx) เป็น `sticky top-0` ให้นาฬิกา/เสียง/บันทึกไม่หลุดพ้นจอเมื่อกาง Minimap
  - เพิ่ม `min-w-[44px]` ที่ปุ่มปิดเสียงหน้าเมนู ([StartScreen.tsx](../src/components/StartScreen.tsx)), ตัด nested scroll มือถือใน [StageNotesDrawer.tsx](../src/components/stage/StageNotesDrawer.tsx), ปรับหัวข้อพรีวิว `line-clamp-2` ใน [CustomEpisodeStudio.tsx](../src/components/CustomEpisodeStudio.tsx), และเพิ่มคำอธิบายบทบาทลับ `>= 2` คนใน [MultiplayerLobby.tsx](../src/components/MultiplayerLobby.tsx)
- **รออนุมัติรอบถัดไป:** Lighthouse & WCAG 2.2 AA Audit, Mobile WebKit E2E Matrix, หรือ `.gitignore` สำหรับ `graphify-out/20??-??-??/`
