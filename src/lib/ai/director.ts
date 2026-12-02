import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { advanceInkStory } from '@/lib/narrative/ink-engine';
import { getDemoNextTurn } from '@/stories/clubroom-404';
import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
  WorldState,
} from '@/stories/types';
import { SegmentSchema } from './story-schema';

const WorldStateUpdateSchema = z.object({
  location: z.string().optional(),
  locationLabel: z.string().optional(),
  tapeState: z
    .enum(['playing', 'stopped', 'broken', 'rewound', 'thrown_away'])
    .optional(),
  doorState: z.enum(['locked', 'forced_open', 'barricaded']).optional(),
  lightsOn: z.boolean().optional(),
  mintStatus: z.string().optional(),
  knightStatus: z.string().optional(),
  addInventory: z.array(z.string()).optional(),
  addClues: z.array(z.string()).optional(),
  addThreads: z.array(z.string()).optional(),
  minutesSpent: z.number().int().min(1).max(4).optional(),
  tensionDelta: z.number().int().min(-35).max(35).optional(),
  trustDelta: z
    .object({
      mint: z.number().int().min(-30).max(30).optional(),
      knight: z.number().int().min(-30).max(30).optional(),
    })
    .optional(),
});

const GameMasterOutputSchema = z.object({
  worldStateUpdate: WorldStateUpdateSchema,
  segments: z.array(SegmentSchema).min(1).max(4),
  choices: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
      })
    )
    .max(3),
  ended: z.boolean(),
  endingId: z.string().optional(),
  endingTitle: z.string().optional(),
  endingSummary: z.string().optional(),
});

const GAME_MASTER_RESPONSE_JSON_SCHEMA = z.toJSONSchema(
  GameMasterOutputSchema
);

function parseClockMinutes(clockTime: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clockTime.trim());
  if (!match) return null;
  const hours = Number.parseInt(match[1], 10);
  const mins = Number.parseInt(match[2], 10);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

function formatClockForBlueprint(
  blueprint: StoryBlueprint,
  minutesLeft: number
): string {
  const startMinutes =
    parseClockMinutes(blueprint.openingTurn.clockTime) ?? 23 * 60 + 45;
  const totalDuration = Math.max(1, blueprint.initialWorldState.minutesLeft);
  const elapsed = Math.max(0, totalDuration - minutesLeft);
  const currentTotal = (startMinutes + elapsed) % 1440;
  const hh = String(Math.floor(currentTotal / 60)).padStart(2, '0');
  const mm = String(currentTotal % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function computeBeatFromMinutesLeft(
  blueprint: StoryBlueprint,
  minutesLeft: number
): number {
  const total = Math.max(1, blueprint.initialWorldState.minutesLeft);
  const ratio = minutesLeft / total;
  if (minutesLeft <= 0) return Math.max(5, blueprint.beats.length);
  if (ratio <= 0.15) return Math.min(4, blueprint.beats.length);
  if (ratio <= 0.4) return Math.min(3, blueprint.beats.length);
  if (ratio <= 0.75) return Math.min(2, blueprint.beats.length);
  return 1;
}

function applyWorldStateUpdate(
  current: WorldState,
  update: z.infer<typeof WorldStateUpdateSchema>,
  maxMinutes: number
): WorldState {
  const spent = update.minutesSpent ?? 2;
  const nextMinutesLeft = Math.max(
    0,
    Math.min(maxMinutes, current.minutesLeft - spent)
  );
  return {
    location: update.location?.trim() || current.location,
    locationLabel: update.locationLabel?.trim() || current.locationLabel,
    tapeState: update.tapeState ?? current.tapeState,
    doorState: update.doorState ?? current.doorState,
    lightsOn: update.lightsOn ?? current.lightsOn,
    mintStatus: update.mintStatus?.trim() || current.mintStatus,
    knightStatus: update.knightStatus?.trim() || current.knightStatus,
    inventory: Array.from(
      new Set([...current.inventory, ...(update.addInventory || [])])
    ),
    activeThreads: Array.from(
      new Set([...current.activeThreads, ...(update.addThreads || [])])
    ).slice(-8),
    minutesLeft: nextMinutesLeft,
  };
}

function buildGameMasterPrompt(blueprint: StoryBlueprint): string {
  const castLines = Object.values(blueprint.cast)
    .map((c) => `- ${c.id} (${c.name}): ${c.voiceDescription}`)
    .join('\n');

  const endingLines = blueprint.endings
    .map((e) => `- ${e.id}: ${e.title} — ${e.conditionSummary}`)
    .join('\n');

  const endClockTime =
    blueprint.beats[blueprint.beats.length - 1]?.clockTime ??
    formatClockForBlueprint(blueprint, 0);

  return `คุณคือ **AI Game Master + นักเขียนบทละครวิทยุสยองขวัญภาษาไทย** ของเกม "${blueprint.title}"

ฉากและบริบท:
${blueprint.setting}

${blueprint.truthSheet}

ตัวละคร:
${castLines}

แนวทางฉากจบ (เลือกหรือปรับให้เข้ากับสิ่งที่เกิดขึ้นจริง):
${endingLines}

กติกาการคุมโลกและการตอบสนอง (สำคัญที่สุด):
1. **ห้ามดึงผู้เล่นกลับเข้ารางสคริปต์เดิมเด็ดขาด!** ไม่ว่าผู้เล่นจะทำอะไรนอกกรอบ (เช่น ทุบ/ปิดอุปกรณ์ พังประตู ปีนออกนอกพื้นที่ จับผิดหรือท้าทายตัวละคร หรือเปลี่ยนจุดที่อยู่) ให้ **เล่นตามผลลัพธ์จริงของการกระทำนั้น** แล้วอัปเดต \`worldStateUpdate\` ให้เปลี่ยนถาวร
2. **รักษาความจริงของคดี (Truth Sheet):** ให้เบาะแส ความลับของ ${blueprint.cast.mint.name} / ${blueprint.cast.knight.name} และเงื่อนงำของ ${blueprint.cast.tape.name} สอดคล้องกับ Truth Sheet เสมอ
3. **จังหวะกดดันตามเวลา:** ใช้ \`minutesSpent\` (1–3 นาทีต่อเทิร์น) เพื่อนับถอยหลังสู่ ${endClockTime} น. หาก \`minutesLeft\` เหลือ <= 6 ให้บรรยากาศหลอนขึ้นตามสภาพปัจจุบัน
4. **เงื่อนไขจบเกม (\`ended: true\`):**
   - จบทันทีถ้าผู้เล่นทำสิ่งอันตรายถึงชีวิต หรือแก้ปม/หนีสำเร็จ
   - หรือจบเมื่อ \`minutesLeft - minutesSpent <= 0\` (ถึง ${endClockTime} น.) โดยเลือกฉากจบที่สอดคล้องกับ \`WorldState\` จริงที่สุด
   - ถ้า \`ended: true\` ให้ \`choices: []\` และกรอก \`endingId\`, \`endingTitle\`, \`endingSummary\` ให้ครบ
5. **สไตล์บทพูดภาษาไทย:** เขียน 2–4 ท่อนสั้นๆ (ท่อนละ 1–2 ประโยค) เป็นภาษาไทยพูดจริงสไตล์ละครวิทยุ/หนังผีไทย แยก:
   - \`text\`: ซับไตเติลสะอาด (ไม่มีแท็ก)
   - \`spokenText\`: ใส่แท็ก ElevenLabs \`[whispers]\`, \`[nervous]\`, \`[gasps]\`, \`[sighs]\`, \`[pauses]\` และ \`...\` (ห้ามใช้ SSML \`<break>\`)
6. **ตัวเลือกถัดไป (\`choices\`):** สร้าง 3 ตัวเลือกสั้นๆ ที่ต่อยอดจาก \`WorldState\` ใหม่จริงๆ
7. ตอบเป็น JSON ที่ตรงตาม schema เท่านั้น`;
}

function buildGenericDemoTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string
): DirectorTurnResponse {
  const currentWorld = state.worldState || blueprint.initialWorldState;
  const nextMinutesLeft = Math.max(0, currentWorld.minutesLeft - 3);
  const nextWorld: WorldState = {
    ...currentWorld,
    minutesLeft: nextMinutesLeft,
    activeThreads: [
      ...currentWorld.activeThreads.slice(-5),
      playerInput.slice(0, 60),
    ],
  };

  const clockTime = formatClockForBlueprint(blueprint, nextMinutesLeft);
  const currentBeat = computeBeatFromMinutesLeft(blueprint, nextMinutesLeft);
  const beatInfo =
    blueprint.beats.find((b) => b.beat === currentBeat) ??
    blueprint.beats[blueprint.beats.length - 1];
  const ended = nextMinutesLeft <= 0;
  const chosenEnding = ended ? blueprint.endings[0] : undefined;
  const isCar = blueprint.ambience === 'car';

  const beatNarration: Record<number, { text: string; spoken: string }> = {
    1: {
      text: `ความเงียบใน${currentWorld.locationLabel}หนักอึ้งขึ้นทันที เสียงรอบตัวเหมือนถูกดูดหายไปชั่วครู่...`,
      spoken: `[pauses] ความเงียบใน${currentWorld.locationLabel}หนักอึ้งขึ้นทันที... [whispers] เสียงรอบตัวเหมือนถูกดูดหายไปชั่วครู่`,
    },
    2: {
      text: beatInfo?.goal
        ? `${beatInfo.goal}... กลิ่นอับชื้นกับความเย็นผิดปกติเริ่มคืบเข้ามาใกล้กว่าเดิม`
        : `เงาบางอย่างขยับผ่านหางตาไปเร็วมาก ก่อนที่ทุกอย่างจะนิ่งสนิทอีกครั้ง`,
      spoken: beatInfo?.goal
        ? `[nervous] ${beatInfo.goal}... [pauses] ความเย็นผิดปกติเริ่มคืบเข้ามาใกล้กว่าเดิม`
        : `[nervous] เงาบางอย่างขยับผ่านหางตาไปเร็วมาก... ก่อนที่ทุกอย่างจะนิ่งสนิทอีกครั้ง`,
    },
    3: {
      text: `เสียงแทรกดังชัดขึ้นราวกับอยู่ชิดข้างหู คำพูดครึ่งๆ กลางๆ เมื่อครู่เริ่มต่อติดเป็นความจริงที่น่าขนลุก`,
      spoken: `[whispers] เสียงแทรกดังชัดขึ้นราวกับอยู่ชิดข้างหู... [gasps] คำพูดเมื่อครู่เริ่มต่อติดเป็นความจริงที่น่าขนลุก`,
    },
    4: {
      text: `เวลาเหลือน้อยลงทุกที ทุกอย่างใน${currentWorld.locationLabel}กำลังบีบให้คุณต้องตัดสินใจเดี๋ยวนี้`,
      spoken: `[nervous] เวลาเหลือน้อยลงทุกที... ทุกอย่างกำลังบีบให้คุณต้องตัดสินใจเดี๋ยวนี้`,
    },
  };

  const nar = beatNarration[currentBeat] ?? beatNarration[4];

  return {
    clockTime,
    currentBeat,
    tensionDelta: 12,
    newClues: [],
    segments: [
      {
        speaker: 'narrator',
        mood: currentBeat >= 3 ? 'panic' : 'tense',
        deliveryNote: 'เล่าช้า กดดันเหมือนละครวิทยุ',
        text: nar.text,
        spokenText: nar.spoken,
        pauseMs: 500,
        sfx: isCar ? 'radio_static' : 'whisper_sting',
      },
      {
        speaker: currentBeat >= 3 ? 'tape' : 'mint',
        mood: currentBeat >= 3 ? 'whisper' : 'tense',
        deliveryNote: 'เสียงสั่นและใกล้เข้ามา',
        text: ended
          ? chosenEnding?.conditionSummary || 'ทุกอย่างจบลงในความมืด...'
          : `${blueprint.cast.mint.name}หันมามองคุณด้วยสายตาหวาดระแวง... "ได้ยินเสียงเมื่อกี้ใช่ไหม อย่าเพิ่งทำอะไรผลีผลามนะ"`,
        spokenText: ended
          ? `[whispers] ${chosenEnding?.conditionSummary || 'ทุกอย่างจบลงในความมืด'}`
          : `[nervous] ได้ยินเสียงเมื่อกี้ใช่ไหม... อย่าเพิ่งทำอะไรผลีผลามนะ`,
        pauseMs: 450,
        sfx: 'none',
      },
    ],
    choices: ended
      ? []
      : [
          { id: 'c1', label: `ตรวจสอบ${currentWorld.locationLabel}ให้ละเอียด` },
          { id: 'c2', label: `ซักถาม ${blueprint.cast.mint.name} ตรงๆ` },
          { id: 'c3', label: `ตั้งใจฟังเสียงจาก ${blueprint.cast.tape.name}` },
        ],
    worldState: nextWorld,
    ended,
    endingId: chosenEnding?.id,
    endingTitle: chosenEnding?.title,
    endingSummary: chosenEnding?.conditionSummary,
    mode: 'demo',
  };
}

function runDemoFallback(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string,
  choiceIndex?: number
): DirectorTurnResponse {
  const currentWorld = state.worldState || blueprint.initialWorldState;

  if (blueprint.id === 'clubroom-404') {
    const ink = advanceInkStory(state.inkStateJson, playerInput, choiceIndex);
    const demo = getDemoNextTurn(state, playerInput, ink.beat);
    return {
      ...demo,
      clockTime: ink.clockTime,
      currentBeat: ink.beat,
      tensionDelta: ink.tension - state.tension,
      trustDelta: {
        mint: ink.trust.mint - state.trust.mint,
        knight: ink.trust.knight - state.trust.knight,
      },
      newClues: ink.newClues.length ? ink.newClues : demo.newClues,
      choices: ink.choices,
      worldState: currentWorld,
      inkStateJson: ink.inkStateJson,
      ended: ink.ended,
      endingId: ink.endingId ?? demo.endingId,
      endingTitle: ink.endingTitle ?? demo.endingTitle,
      endingSummary: ink.endingSummary ?? demo.endingSummary,
      mode: 'demo',
    };
  }

  return buildGenericDemoTurn(blueprint, state, playerInput);
}

function logDirectorTelemetry(payload: {
  storyId: string;
  model: string;
  mode: 'gemini' | 'demo';
  latencyMs: number;
  ended: boolean;
  fallbackReason?: string;
}): void {
  console.info(JSON.stringify({ event: 'director.turn', ...payload }));
}

/**
 * World-State Sandbox Game Master (Gemini) with deterministic fallback (Demo Mode).
 */
export async function generateNextTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string,
  choiceIndex?: number
): Promise<DirectorTurnResponse> {
  const startedAt = Date.now();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';
  const currentWorld = state.worldState || blueprint.initialWorldState;
  const endClockTime =
    blueprint.beats[blueprint.beats.length - 1]?.clockTime ??
    formatClockForBlueprint(blueprint, 0);

  if (!apiKey) {
    const fallback = runDemoFallback(blueprint, state, playerInput, choiceIndex);
    logDirectorTelemetry({
      storyId: blueprint.id,
      model,
      mode: 'demo',
      latencyMs: Date.now() - startedAt,
      ended: fallback.ended,
      fallbackReason: 'missing_api_key',
    });
    return fallback;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const recentHistory = state.history
      .slice(-8)
      .map((h) => `${h.role === 'user' ? 'ผู้เล่น' : 'เหตุการณ์'}: ${h.summary}`)
      .join('\n');

    const userPrompt = `สถานะโลกปัจจุบัน (WorldState):
- เวลา: ${state.clockTime} (เหลือเวลาอีก ${currentWorld.minutesLeft} นาทีก่อน ${endClockTime})
- สถานที่: ${currentWorld.locationLabel} (${currentWorld.location})
- สถานะเสียง/เทป/วิทยุ: ${currentWorld.tapeState} | ทางออก/ประตู: ${currentWorld.doorState} | ไฟ: ${currentWorld.lightsOn ? 'เปิด' : 'ดับ'}
- สถานะ ${blueprint.cast.mint.name}: ${currentWorld.mintStatus} (ความไว้ใจ ${state.trust.mint}/100)
- สถานะ ${blueprint.cast.knight.name}: ${currentWorld.knightStatus} (ความไว้ใจ ${state.trust.knight}/100)
- ของที่มี: ${currentWorld.inventory.join(', ') || 'ไม่มี'}
- เบาะแสที่พบแล้ว: ${state.cluesFound.join(' | ') || 'ยังไม่มี'}
- ผลพวงที่เกิดขึ้นแล้ว: ${currentWorld.activeThreads.join(' | ') || 'ไม่มี'}
- ความตึงเครียด: ${state.tension}/100

เหตุการณ์ล่าสุด:
${recentHistory}

สิ่งที่ผู้เล่นเพิ่งพูด/ทำในเทิร์นนี้:
"${playerInput}"

จำลองผลลัพธ์จริง อัปเดต WorldState และเขียนบทพูดภาษาไทย 2–4 ท่อน`;

    const systemInstruction = buildGameMasterPrompt(blueprint);
    let parsed: z.infer<typeof GameMasterOutputSchema> | null = null;
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseJsonSchema: GAME_MASTER_RESPONSE_JSON_SCHEMA,
            temperature: 0.85,
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error('Empty Game Master response');
        }

        parsed = GameMasterOutputSchema.parse(JSON.parse(rawText));
        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!parsed) {
      throw lastError ?? new Error('Game Master failed to produce valid JSON');
    }

    const nextWorld = applyWorldStateUpdate(
      currentWorld,
      parsed.worldStateUpdate,
      blueprint.initialWorldState.minutesLeft
    );
    const shouldEnd = parsed.ended || nextWorld.minutesLeft <= 0;
    const clockTime = formatClockForBlueprint(blueprint, nextWorld.minutesLeft);
    const currentBeat = computeBeatFromMinutesLeft(
      blueprint,
      nextWorld.minutesLeft
    );
    const defaultEnding = blueprint.endings[blueprint.endings.length - 1];

    logDirectorTelemetry({
      storyId: blueprint.id,
      model,
      mode: 'gemini',
      latencyMs: Date.now() - startedAt,
      ended: shouldEnd,
    });

    return {
      clockTime,
      currentBeat,
      tensionDelta: parsed.worldStateUpdate.tensionDelta ?? 8,
      trustDelta: parsed.worldStateUpdate.trustDelta,
      newClues: parsed.worldStateUpdate.addClues ?? [],
      segments: parsed.segments,
      choices: shouldEnd ? [] : parsed.choices,
      worldState: nextWorld,
      ended: shouldEnd,
      endingId: shouldEnd
        ? parsed.endingId || defaultEnding?.id || 'ending_unfinished'
        : undefined,
      endingTitle: shouldEnd
        ? parsed.endingTitle || defaultEnding?.title || 'บทสรุปของค่ำคืน'
        : undefined,
      endingSummary: shouldEnd
        ? parsed.endingSummary ||
          defaultEnding?.conditionSummary ||
          'เรื่องราวในค่ำคืนนี้จบลงท่ามกลางความเงียบงัน'
        : undefined,
      mode: 'gemini',
    };
  } catch (error) {
    console.warn('[iVoice Director] Game Master fallback to demo:', error);
    const fallback = runDemoFallback(blueprint, state, playerInput, choiceIndex);
    logDirectorTelemetry({
      storyId: blueprint.id,
      model,
      mode: 'demo',
      latencyMs: Date.now() - startedAt,
      ended: fallback.ended,
      fallbackReason: error instanceof Error ? error.message.slice(0, 120) : 'unknown_error',
    });
    return fallback;
  }
}
