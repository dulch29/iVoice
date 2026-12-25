# Project Status

- **อัปเดตล่าสุด:** 2026-12-25
- **Branch:** `master` (merge & push `feat/split-party-director` `0391467`, commit `16e6ff0` SSE + Voice Immersion Pack, และรวม `stash@{0}` เรียบร้อยแล้ว)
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

## ผล Baseline Check ล่าสุด (2026-12-25 — `master` `0391467` + uncommitted SSE & Voice Immersion Pack)
- `npx tsc --noEmit` — ผ่าน (exit `0`)
- `npm run lint` — ผ่าน (exit `0`, 0 errors, 0 warnings)
- `npm test` — ผ่านครบ (33 test files / 411 tests; รันซ้ำ `ui-primitives.test.tsx` + `voice-input.test.tsx` หลังโหลด CPU สูงผ่านทั้งหมด)
- `npm run test:story` — ผ่าน (exit `0`, `3` paths: `ending_release`, `ending_no_shadow`, `ending_same_tape`)
- `npm run build` — ผ่าน (exit `0`, `21/21` pages รวม `/api/rooms/[code]/cast`, `/api/rooms/[code]/clash`, และ SSE `/api/story/turn`)
- `npm run test:e2e` — ผ่านครบ (exit `0`, `15/15`: `cast-pvp-flow.spec.ts` `2/2`, `coverage.spec.ts` `5/5`, `phase1-ui.spec.ts` `4/4`, `smoke.spec.ts` `4/4`)

## ข้อจำกัดและข้อควรระวัง
- Next.js 16 มี breaking changes จากเวอร์ชันเก่า — ต้องเช็ก `node_modules/next/dist/docs/` ก่อนแก้ routing/API/config
- ห้ามเรียก API จริงที่มีค่าใช้จ่าย/ผลข้างเคียง (ElevenLabs, Gemini, Vercel Blob, `generate:sfx`) หรือ `git push` / deploy production โดยไม่ได้รับอนุญาต
- มาตรฐาน line ending ของ repo: `CRLF`

## งานค้าง / Next Action
- **P0..P2, Strict Polish, E2E, Graph, Mobile `375×667`, V3 เฟส 1–3 (`d0cf6ea`, `3215f04`, `3edb0a5`) และ Co-op Room Hub เสร็จแล้ว (รอผู้ใช้ตรวจ/สั่ง commit):**
  - ปรับ [MultiplayerLobby.tsx](../src/components/MultiplayerLobby.tsx) เป็น **Single-Screen Dual-Action Co-op Room Hub** ในธีม Full-Bleed Cinema + อัปเดต [ui-primitives.test.tsx](../src/components/__tests__/ui-primitives.test.tsx):
    - **หน้าเข้าเล่น (`!room`)**: หัวข้อใหญ่ `เล่นกับเพื่อน` + ช่องกรอกชื่อเล่นร่วมกัน (`#mp-host-name` / `#mp-join-name`) แล้วแบ่ง 2 คอลัมน์ทันทีโดยไม่ต้องสลับแท็บ: ซ้าย **สร้างห้องใหม่** (แถวตลับเทปกะทัดรัดพร้อมปกเล็ก 16:9, ปุ่ม `‹`/`›` และปุ่ม `เปลี่ยนตอน` + `+ สร้างตอน Custom`) คู่ปุ่ม `สร้างห้อง`, ขวา **เข้าห้องด้วยรหัส** (`#mp-join-code` + ปุ่ม `เข้าร่วมห้อง` ที่เน้นแดงเมื่อกรอกครบ 4 ตัว)
    - **ห้องรอเพื่อน (`Waiting Room`)**: แบ่ง 12-col Editorial Split — ซ้ายเป็นชื่อตอน + รหัสห้องขนาดใหญ่ (`data-testid="room-code"`) + ปุ่มคัดลอกรหัส/ลิงก์ + ปุ่ม `เริ่มฟังเทปพร้อมกัน`, ขวาเป็นรายชื่อสมาชิกแบบเส้นคั่นบาง (`divide-y`) ไม่บังภาพฉากหลัง
  - **ผลตรวจรอบล่าสุด (2026-12-16 หลังแก้รอบมือถือ):** `tsc`, `lint` (0 errors, 0 warnings), `vitest` (`28` files / `283` tests), `build` (`18` routes), `test:e2e` (`13/13`), และ Live QA บน `http://127.0.0.1:3126` (`375×667` title `width=207px`, `0px` horizontal overflow, tap targets `>= 44px`, `1280×800` 1 แถวสวยสะอาด, `0` console/HTTP errors) ผ่านครบ
  - ข้อสังเกตที่ค้างจากเฟส 1 (`StartScreen` pre-existing): หากสลับไปเลือก `TAPE 02` แล้วกด reload หน้าเว็บทันที มี React hydration `#418` 1 ครั้งจาก `sessionStorage` initializer
- **รออนุมัติรอบถัดไป:** ตรวจผลหน้า `เล่นกับเพื่อน` และสั่ง **commit / push** (หมายเหตุ: หากผู้ใช้เปิดแท็บ `http://localhost:3120/` อยู่ อย่าลืมรีสตาร์ทเซิร์ฟเวอร์พอร์ต `3120` เพื่อเห็นชุดใหม่)
