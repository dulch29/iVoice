import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { GameState, StoryBlueprint } from '@/stories/types';
import { getGeminiKeyCount, runWithGeminiModelFailover } from './gemini-keys';

const SHOWRUNNER_TIMEOUT_MS = 10_000;
const MAX_NOTE_LENGTH = 240;

export interface ShowrunnerNoteParams {
  blueprint: StoryBlueprint;
  state: GameState;
  playerNames: string[];
  lastTurnActions?: Array<{ playerName: string; text: string }>;
  byokKey?: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function buildThinkingConfig(modelName: string) {
  if (/gemini-3/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL ?? ThinkingLevel.LOW };
  }
  if (/gemini-2\.5/i.test(modelName)) {
    return { thinkingBudget: 64 };
  }
  return undefined;
}

function cleanShowrunnerNote(raw: string): string | null {
  const collapsed = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();

  if (!collapsed) return null;
  if (collapsed.length <= MAX_NOTE_LENGTH) return collapsed;
  return `${collapsed.slice(0, MAX_NOTE_LENGTH - 3).trimEnd()}...`;
}

/**
 * Generates a compact Thai Showrunner Director Note (<= 240 chars) in the background
 * with a hard 10s timeout. Never throws — returns null on any error.
 */
export async function generateShowrunnerNote(
  params: ShowrunnerNoteParams
): Promise<string | null> {
  try {
    if (getGeminiKeyCount() === 0 && !params.byokKey?.trim()) {
      return null;
    }

    const { blueprint, state, playerNames, lastTurnActions, byokKey } = params;
    const recentHistory = state.history
      .slice(-6)
      .map((h) => `${h.role === 'user' ? 'ผู้เล่น' : 'เหตุการณ์'}: ${h.summary.slice(0, 140)}`)
      .join('\n');

    const sceneMap = state.worldState?.sceneMap;
    const unvisitedNodes = (sceneMap?.nodes ?? [])
      .filter((n) => n.status !== 'visited')
      .map((n) => n.label)
      .slice(0, 5);
    const missingItems = (sceneMap?.items ?? [])
      .filter((i) => i.status === 'spotted' || i.status === 'lost')
      .map((i) => i.name)
      .slice(0, 5);

    const lastActionsText = (lastTurnActions ?? [])
      .map((a) => `${a.playerName}: ${a.text.slice(0, 100)}`)
      .join(' | ');

    const systemInstruction =
      'คุณคือ Showrunner ผู้ช่วยหลังบ้านของเกมเสียงภาษาไทย เขียนโน้ตผู้กำกับภาษาไทยสั้นกระชับไม่เกิน 240 ตัวอักษร (1 บรรทัด ห้ามใส่ markdown หรือ JSON) โดยต้องมีครบ 3 อย่าง: (1) callback ถึงการกระทำเด่นของผู้เล่นก่อนหน้า (2) ชื่อผู้เล่นที่ยังได้ซีนน้อยเพื่อดึงเข้าจุดสนใจเทิร์นหน้า (3) สะกิดไปยังจุดที่ยังไม่เคยสำรวจหรือไอเท็มภารกิจที่ยังขาด';

    const userPrompt = [
      `ตอน: ${blueprint.title} | เป้าหมาย: ${blueprint.goal ?? '-'}`,
      `ผู้เล่น: ${playerNames.join(', ') || 'คุณ'} | เทิร์นที่: ${state.turnCount}`,
      lastActionsText ? `การกระทำล่าสุด: ${lastActionsText}` : '',
      unvisitedNodes.length > 0 ? `จุดที่ยังไม่ไป: ${unvisitedNodes.join(', ')}` : '',
      missingItems.length > 0 ? `ไอเท็มที่ยังขาด: ${missingItems.join(', ')}` : '',
      recentHistory ? `ประวัติย่อ:\n${recentHistory}` : '',
      'สรุปเป็นโน้ตผู้กำกับ 1 ประโยคสั้นๆ ไม่เกิน 240 ตัวอักษร:',
    ]
      .filter(Boolean)
      .join('\n');

    const { result } = await withTimeout(
      runWithGeminiModelFailover(
        async (apiKey, model) => {
          const ai = new GoogleGenAI({ apiKey });
          const thinkingConfig = buildThinkingConfig(model);
          const response = await ai.models.generateContent({
            model,
            contents: userPrompt,
            config: {
              systemInstruction,
              temperature: 0.7,
              maxOutputTokens: 180,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          });
          const text = response.text?.trim() ?? '';
          if (!text) {
            throw new Error('Empty showrunner response');
          }
          return text;
        },
        { byokKey }
      ),
      SHOWRUNNER_TIMEOUT_MS,
      'Showrunner note'
    );

    return cleanShowrunnerNote(result);
  } catch {
    return null;
  }
}
