import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { advanceInkStory } from '@/lib/narrative/ink-engine';
import {
  getDemoNextTurn,
  INITIAL_CLUBROOM_WORLD_STATE,
} from '@/stories/clubroom-404';
import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
  WorldState,
} from '@/stories/types';

const SegmentSchema = z.object({
  speaker: z.enum(['narrator', 'mint', 'knight', 'tape']),
  mood: z.enum(['eerie', 'tense', 'panic', 'whisper', 'revelation', 'calm']),
  deliveryNote: z.string().min(1),
  text: z.string().min(1),
  spokenText: z.string().min(1),
  pauseMs: z.number().int().min(150).max(2000),
  sfx: z
    .enum([
      'none',
      'tape_click',
      'door_lock',
      'footsteps',
      'knock',
      'power_out',
      'phone_buzz',
      'heartbeat_spike',
      'whisper_sting',
    ])
    .optional(),
});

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
  minutesSpent: z.number().int().min(1).max(4).default(2),
  tensionDelta: z.number().int().min(-35).max(35).default(8),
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

function formatClockFromMinutesLeft(minutesLeft: number): string {
  if (minutesLeft <= 0) return '00:00';
  const minute = Math.max(45, Math.min(59, 60 - minutesLeft));
  return `23:${String(minute).padStart(2, '0')}`;
}

function computeBeatFromMinutesLeft(minutesLeft: number): number {
  if (minutesLeft <= 0) return 5;
  if (minutesLeft <= 2) return 4;
  if (minutesLeft <= 6) return 3;
  if (minutesLeft <= 11) return 2;
  return 1;
}

function applyWorldStateUpdate(
  current: WorldState,
  update: z.infer<typeof WorldStateUpdateSchema>
): WorldState {
  const nextMinutesLeft = Math.max(
    0,
    Math.min(15, current.minutesLeft - update.minutesSpent)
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

  return `คุณคือ **AI Game Master + นักเขียนบทละครวิทยุสยองขวัญภาษาไทย** ของเกม "${blueprint.title}"

${blueprint.truthSheet}

ตัวละคร:
${castLines}

แนวทางฉากจบ (เลือกหรือปรับให้เข้ากับสิ่งที่เกิดขึ้นจริง):
${endingLines}

กติกาการคุมโลกและการตอบสนอง (สำคัญที่สุด):
1. **ห้ามดึงผู้เล่นกลับเข้ารางสคริปต์เดิมเด็ดขาด!** ไม่ว่าผู้เล่นจะทำอะไรนอกกรอบ (เช่น ทุบเครื่องอัดเสียงพัง, พังประตู, ปีนหน้าต่าง, โยนของ, จับผิดหรือท้าทายตัวละคร, เดินออกไปโถงทางเดิน/ห้องเก็บของ) ให้ **เล่นตามผลลัพธ์จริงของการกระทำนั้น** แล้วอัปเดต \`worldStateUpdate\` ให้เปลี่ยนถาวร (เช่น ถ้าทุบเทปพัง \`tapeState: "broken"\` เทิร์นต่อๆ ไปเครื่องเทปต้องพังอยู่จริง เสียงพี่พราวอาจย้ายไปดังจากมือถือหรือความมืดแทน)
2. **รักษาความจริงของคดี (Truth Sheet):** ให้เบาะแส ความลับของไนท์/มิ้นต์ และโครงสร้างตึกสอดคล้องกับ Truth Sheet เสมอ
3. **จังหวะกดดันตามเวลา:** ใช้ \`minutesSpent\` (1–3 นาทีต่อเทิร์น) เพื่อนับถอยหลังสู่ 00:00 น. หาก \`minutesLeft\` เหลือ <= 6 ให้บรรยากาศหลอนขึ้นตามสภาพห้องปัจจุบัน (เช่น ไฟดับ, เงาแปลกๆ, เสียงเคาะจากจุดที่ผู้เล่นอยู่)
4. **เงื่อนไขจบเกม (\`ended: true\`):**
   - จบทันทีถ้าผู้เล่นทำสิ่งอันตรายถึงชีวิต (เช่น กระโดด/พลัดตกหน้าต่างชั้น 4 → \`ending_reckless_fate\`) หรือแก้ปม/หนีสำเร็จ
   - หรือจบเมื่อ \`minutesLeft - minutesSpent <= 0\` (ถึง 00:00 น.) โดยเลือกฉากจบที่สอดคล้องกับ \`WorldState\` จริงที่สุด
   - ถ้า \`ended: true\` ให้ \`choices: []\` และกรอก \`endingId\`, \`endingTitle\`, \`endingSummary\` ให้ครบ
5. **สไตล์บทพูดภาษาไทย:** เขียน 2–4 ท่อนสั้นๆ (ท่อนละ 1–2 ประโยค) เป็นภาษาไทยพูดจริงสไตล์ละครวิทยุ/หนังผีไทย แยก:
   - \`text\`: ซับไตเติลสะอาด (ไม่มีแท็ก)
   - \`spokenText\`: ใส่แท็ก ElevenLabs \`[whispers]\`, \`[nervous]\`, \`[gasps]\`, \`[sighs]\`, \`[pauses]\` และ \`...\`
6. **ตัวเลือกถัดไป (\`choices\`):** สร้าง 3 ตัวเลือกสั้นๆ ที่ต่อยอดจาก \`WorldState\` ใหม่จริงๆ
7. ตอบเป็น JSON ที่ตรงตาม schema เท่านั้น`;
}

/**
 * World-State Sandbox Game Master (Gemini) with deterministic Ink fallback (Demo Mode).
 */
export async function generateNextTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string,
  choiceIndex?: number
): Promise<DirectorTurnResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';
  const currentWorld = state.worldState || INITIAL_CLUBROOM_WORLD_STATE;

  if (!apiKey) {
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

  try {
    const ai = new GoogleGenAI({ apiKey });

    const recentHistory = state.history
      .slice(-8)
      .map((h) => `${h.role === 'user' ? 'ผู้เล่น' : 'เหตุการณ์'}: ${h.summary}`)
      .join('\n');

    const userPrompt = `สถานะโลกปัจจุบัน (WorldState):
- เวลา: ${state.clockTime} (เหลือเวลาอีก ${currentWorld.minutesLeft} นาทีก่อนเที่ยงคืน)
- สถานที่: ${currentWorld.locationLabel} (${currentWorld.location})
- เครื่องอัดเสียง: ${currentWorld.tapeState} | ประตู: ${currentWorld.doorState} | ไฟในห้อง: ${currentWorld.lightsOn ? 'เปิด' : 'ดับ'}
- สถานะมิ้นต์: ${currentWorld.mintStatus} (ความไว้ใจ ${state.trust.mint}/100)
- สถานะไนท์: ${currentWorld.knightStatus} (ความไว้ใจ ${state.trust.knight}/100)
- ของที่มี: ${currentWorld.inventory.join(', ') || 'ไม่มี'}
- เบาะแสที่พบแล้ว: ${state.cluesFound.join(' | ') || 'ยังไม่มี'}
- ผลพวงที่เกิดขึ้นแล้ว: ${currentWorld.activeThreads.join(' | ') || 'ไม่มี'}
- ความตึงเครียด: ${state.tension}/100

เหตุการณ์ล่าสุด:
${recentHistory}

สิ่งที่ผู้เล่นเพิ่งพูด/ทำในเทิร์นนี้:
"${playerInput}"

จำลองผลลัพธ์จริง อัปเดต WorldState และเขียนบทพูดภาษาไทย 2–4 ท่อน`;

    const response = await ai.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction: buildGameMasterPrompt(blueprint),
        responseMimeType: 'application/json',
        temperature: 0.85,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new Error('Empty Game Master response');
    }

    const parsed = GameMasterOutputSchema.parse(JSON.parse(rawText));
    const nextWorld = applyWorldStateUpdate(
      currentWorld,
      parsed.worldStateUpdate
    );
    const shouldEnd = parsed.ended || nextWorld.minutesLeft <= 0;
    const clockTime = formatClockFromMinutesLeft(nextWorld.minutesLeft);
    const currentBeat = computeBeatFromMinutesLeft(nextWorld.minutesLeft);

    return {
      clockTime,
      currentBeat,
      tensionDelta: parsed.worldStateUpdate.tensionDelta,
      trustDelta: parsed.worldStateUpdate.trustDelta,
      newClues: parsed.worldStateUpdate.addClues ?? [],
      segments: parsed.segments,
      choices: shouldEnd ? [] : parsed.choices,
      worldState: nextWorld,
      ended: shouldEnd,
      endingId: shouldEnd
        ? parsed.endingId || 'ending_escaped_unfinished'
        : undefined,
      endingTitle: shouldEnd
        ? parsed.endingTitle || 'บทสรุปหลังเที่ยงคืน'
        : undefined,
      endingSummary: shouldEnd
        ? parsed.endingSummary ||
          'เวลาล่วงเลยเข้าสู่วันใหม่ท่ามกลางความมืดของห้องชมรมชั้นสี่'
        : undefined,
      mode: 'gemini',
    };
  } catch (error) {
    console.warn('[iVoice Director] Game Master fallback to demo:', error);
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
}
