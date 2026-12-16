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
- **P0..P2, Strict Polish, E2E, Graph, Mobile `375×667`, V3 เฟส 1 (`d0cf6ea`), V3 เฟส 2 (`3215f04`) เสร็จแล้ว**
- **V3 Redesign เฟส 3 (Co-op Analog Radio Lobby & Stage + Modals + Episodes Archive) เสร็จแล้ว (รอผู้ใช้ตรวจ/สั่ง commit):**
  - ปรับ [MultiplayerLobby.tsx](../src/components/MultiplayerLobby.tsx) เป็น Analog Radio Lobby (รหัสห้อง `data-testid="room-code"` ขนาดใหญ่, `VisualModeToggle variant="minimal"`, การ์ด/ปุ่มขอบคม `rounded-[2px]`, เปิดภาพฉาก)
  - แปลง [MultiplayerStage.tsx](../src/components/MultiplayerStage.tsx) เป็น **2-Beat Cinema HUD** ร่วมกับ [StageHeader.tsx](../src/components/stage/StageHeader.tsx), [StageNotesDrawer.tsx](../src/components/stage/StageNotesDrawer.tsx) (Tabbed Map/Bag/Transcript), และ [StageActionBar.tsx](../src/components/stage/StageActionBar.tsx) คง `SecretRoleReveal`, `selfSecretWhisper`, `Crisis Timer`, และ stale-poll guard ครบ
  - ปรับโทเคน Film Noir (`rounded-[2px]`, `#0E0E10`, Serif) ใน [CaseTapeSummary.tsx](../src/components/CaseTapeSummary.tsx), [PasscodePrompt.tsx](../src/components/PasscodePrompt.tsx), และ [SecretRoleReveal.tsx](../src/components/stage/SecretRoleReveal.tsx) + อัปเดต [stages.test.tsx](../src/components/__tests__/stages.test.tsx)
  - ปรับหน้า `เลือกตลับเทป (Episodes)` ([StartScreen.tsx](../src/components/StartScreen.tsx), [StorySelector.tsx](../src/components/StorySelector.tsx), [EndingsProgress.tsx](../src/components/EndingsProgress.tsx), [registry.ts](../src/stories/registry.ts)) เป็น **Full-Bleed Hero + Horizontal 5-Card 16:9 Poster Strip** (แถบล่าง 5 ใบแบบ grid บน Desktop และปัดซ้าย-ขวา `scroll-snap` จบใน 1 จอบน Mobile `375×667`) พร้อมปุ่ม `+ สร้างตอนใหม่ตามใจคุณ` / `ส่งออก` / `นำเข้า` ด้านบนขวา
  - ข้อสังเกตที่ค้างจากเฟส 1 (`StartScreen` pre-existing): หากสลับไปเลือก `TAPE 02` แล้วกด reload หน้าเว็บทันที มี React hydration `#418` 1 ครั้งจาก `sessionStorage` initializer
- **รออนุมัติรอบถัดไป:** **commit เฟส 3 + หน้า Episodes** และ **git push** (รวม `d0cf6ea`, `3215f04` และชุดนี้) ขึ้น `origin/master`
