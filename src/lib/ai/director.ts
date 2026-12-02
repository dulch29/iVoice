import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  advanceInkStory,
  getCurrentInkChoices,
} from '@/lib/narrative/ink-engine';
import { getDemoNextTurn } from '@/stories/clubroom-404';
import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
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

const ScreenwriterOutputSchema = z.object({
  segments: z.array(SegmentSchema).min(1).max(4),
  choices: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
      })
    )
    .max(3)
    .optional(),
});

function buildScreenwriterPrompt(blueprint: StoryBlueprint): string {
  const castLines = Object.values(blueprint.cast)
    .map((c) => `- ${c.id} (${c.name}): ${c.voiceDescription}`)
    .join('\n');

  return `คุณคือ "นักเขียนบทละครวิทยุสยองขวัญภาษาไทย" (Thai Horror Radio-Drama Screenwriter)
เรื่อง: ${blueprint.title}

ตัวละคร:
${castLines}

กติกาการเขียนบท (สำคัญมาก):
1. ท่อนแรก (segments[0]) **ต้องตอบสนองต่อคำพูดหรือการกระทำล่าสุดของผู้เล่นโดยตรง** (เช่น ถ้าผู้เล่นตะโกน, พูดเล่น, ขว้างของ, ถามจี้, หรือทำสิ่งนอกสคริปต์ ตัวละครหรือผู้บรรยายต้องพูดถึง/โต้ตอบการกระทำนั้นจริงๆ ก่อน แล้วค่อยเชื่อมเข้าสู่ Canon Fact ของฉากนี้)
2. โครงเรื่อง ความจริงของคดี และฉากจบถูกกำหนดโดย Story Engine (Ink) แล้ว — ห้ามแต่งเรื่องขัดแย้งกับ Canon Fact ที่ได้รับเด็ดขาด
3. เขียนบทพูด/บทบรรยาย 2–4 ท่อนสั้นๆ (ท่อนละ 1–2 ประโยค) ที่ฟังเป็น **ภาษาไทยพูดจริง** สไตล์ละครวิทยุ/หนังผีไทย (ห้ามใช้สำนวนแปลภาษาอังกฤษแข็งๆ)
4. แยก 2 ฟิลด์ต่อ 1 ท่อน:
   - "text": ข้อความซับไตเติลสะอาด (ห้ามมีแท็ก [whispers] ฯลฯ)
   - "spokenText": ข้อความสำหรับระบบพากย์ AI โดยแทรกแท็กอารมณ์ [whispers], [nervous], [gasps], [sighs], [pauses] และจุดไข่ปลา ... เพื่อคุมจังหวะหยุดหายใจให้หลอนและเป็นธรรมชาติ
5. ใส่ pauseMs (350–900) และ sfx ให้เข้ากับจังหวะเรื่อง
6. ถ้าเรื่องยังไม่จบ ให้สร้าง "choices" 3 ข้อสั้นๆ ที่ต่อยอดจากสิ่งที่ผู้เล่นเพิ่งทำด้วย
7. ตอบเป็น JSON รูปแบบ { "segments": [...], "choices": [...] } เท่านั้น`;
}

async function classifyFreeformIntent(
  apiKey: string,
  model: string,
  playerInput: string,
  choices: string[]
): Promise<number | undefined> {
  if (choices.length <= 1) return undefined;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const list = choices.map((c, i) => `${i}: ${c}`).join('\n');
    const res = await ai.models.generateContent({
      model,
      contents: `ผู้เล่นพูด/พิมพ์ว่า: "${playerInput}"\nทางเลือกที่มี:\n${list}\n\nเลือก index (0 ถึง ${choices.length - 1}) ที่ตรงกับเจตนาของผู้เล่นที่สุด ตอบเป็น JSON { "choiceIndex": number } เท่านั้น`,
      config: {
        responseMimeType: 'application/json',
        temperature: 0,
      },
    });
    const parsed = z
      .object({ choiceIndex: z.number().int().min(0).max(choices.length - 1) })
      .parse(JSON.parse(res.text?.trim() || '{}'));
    return parsed.choiceIndex;
  } catch {
    return undefined;
  }
}

/**
 * 2-Stage Hybrid Director:
 * Stage 1: Deterministic Ink engine guarantees consistent plot, clues, clock, and endings.
 * Stage 2: Gemini Thai Horror Screenwriter writes natural spoken dialogue reacting to the player.
 */
export async function generateNextTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string,
  choiceIndex?: number
): Promise<DirectorTurnResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';

  let resolvedChoiceIndex = choiceIndex;
  if (typeof resolvedChoiceIndex !== 'number' && apiKey) {
    const currentChoices = getCurrentInkChoices(state.inkStateJson);
    resolvedChoiceIndex = await classifyFreeformIntent(
      apiKey,
      model,
      playerInput,
      currentChoices
    );
  }

  // Stage 1: Deterministic Ink skeleton
  const ink = advanceInkStory(
    state.inkStateJson,
    playerInput,
    resolvedChoiceIndex
  );
  const tensionDelta = ink.tension - state.tension;
  const trustDelta = {
    mint: ink.trust.mint - state.trust.mint,
    knight: ink.trust.knight - state.trust.knight,
  };

  if (!apiKey) {
    const demo = getDemoNextTurn(state, playerInput, ink.beat);
    return {
      ...demo,
      clockTime: ink.clockTime,
      currentBeat: ink.beat,
      tensionDelta,
      trustDelta,
      newClues: ink.newClues.length ? ink.newClues : demo.newClues,
      choices: ink.choices,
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
      .slice(-6)
      .map((h) => `${h.role === 'user' ? 'ผู้เล่น' : 'เหตุการณ์'}: ${h.summary}`)
      .join('\n');

    const userPrompt = `การตัดสินใจของผู้เล่น: "${playerInput}"

Canon Fact ที่เกิดขึ้นในฉากนี้ (Beat ${ink.beat}/5 เวลา ${ink.clockTime}):
${ink.canonSummary}
${ink.newClues.length ? `เบาะแสใหม่ที่เพิ่งพบ: ${ink.newClues.join(' | ')}` : ''}
${ink.ended ? `ฉากจบ: ${ink.endingTitle} — ${ink.endingSummary}` : ''}

เหตุการณ์ก่อนหน้า:
${recentHistory}

เขียนบทพูด/บรรยายภาษาไทย 2–4 ท่อนที่ตอบสนองต่อการกระทำของผู้เล่นและถ่ายทอด Canon Fact นี้ให้หลอนและสมจริงที่สุด`;

    const response = await ai.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction: buildScreenwriterPrompt(blueprint),
        responseMimeType: 'application/json',
        temperature: 0.78,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new Error('Empty screenwriter response');
    }

    const parsed = ScreenwriterOutputSchema.parse(JSON.parse(rawText));

    return {
      clockTime: ink.clockTime,
      currentBeat: ink.beat,
      tensionDelta,
      trustDelta,
      newClues: ink.newClues,
      segments: parsed.segments,
      choices:
        !ink.ended && parsed.choices && parsed.choices.length > 0
          ? parsed.choices
          : ink.choices,
      inkStateJson: ink.inkStateJson,
      ended: ink.ended,
      endingId: ink.endingId,
      endingTitle: ink.endingTitle,
      endingSummary: ink.endingSummary,
      mode: 'gemini',
    };
  } catch (error) {
    console.warn('[iVoice Director] Screenwriter fallback to demo:', error);
    const demo = getDemoNextTurn(state, playerInput, ink.beat);
    return {
      ...demo,
      clockTime: ink.clockTime,
      currentBeat: ink.beat,
      tensionDelta,
      trustDelta,
      newClues: ink.newClues.length ? ink.newClues : demo.newClues,
      choices: ink.choices,
      inkStateJson: ink.inkStateJson,
      ended: ink.ended,
      endingId: ink.endingId ?? demo.endingId,
      endingTitle: ink.endingTitle ?? demo.endingTitle,
      endingSummary: ink.endingSummary ?? demo.endingSummary,
      mode: 'demo',
    };
  }
}
