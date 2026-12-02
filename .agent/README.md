# `.agent` — Project iVoice Skills, Rules & Tooling

Workspace-local agent configuration for **Project iVoice**, so both teammates get consistent voice, audio, UI, and planning behavior out of the box.

## Included Skills (`.agent/skills/`)

| Skill | Purpose |
|---|---|
| `text-to-speech` | ElevenLabs `eleven_v3` / `eleven_v4` Thai voice acting, audio tags (`[whispers]`, `[pauses]`), and safe premade voice selection |
| `sound-effects` | ElevenLabs SFX v3 (`eleven_text_to_sound_v3`) horror foley & looping ambience generation |
| `antislop-ui` | Anti-slop UI constraints (no generic gradients, no glassmorphism, strict palette restraint) |
| `frontend-design` | Intentional minimal visual hierarchy & typography |
| `planning-and-task-breakdown` | Vertical slicing, acceptance criteria, and 2-person task breakdown (`tasks/plan.md`, `tasks/tasks-you.md`, `tasks/tasks-friend.md`) |

## Project Rules (`.agent/rules/`)
- [`ivoice.md`](./rules/ivoice.md) — Tech stack, UI rules, 2-person folder ownership, and pre-push checks.

## Project Tools & Scripts

- `npm run dev` — Start local Next.js dev server (`http://localhost:3000`)
- `npm run generate:sfx` — Generate/refresh ElevenLabs SFX v3 assets in `public/audio/` (`scripts/generate-sfx.mjs`)
- `npm run test:story` — Compile & test all endings of the `inkjs` fallback script (`scripts/test-ink.mjs`)
- `npx tsc --noEmit && npm run lint && npm run build` — Full verification gate
- **Deployment:** GitHub (`dulch29/iVoice`) auto-deploys `master` to Vercel (`https://ivoice-pi.vercel.app`)

### Optional Global Skill Install
If you want the ElevenLabs skills installed globally across other projects too:
```bash
npx skills add elevenlabs/skills@text-to-speech -g -y
npx skills add elevenlabs/skills@sound-effects -g -y
```
