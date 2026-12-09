import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { advanceInkStory } from '@/lib/narrative/ink-engine';
import { getDemoNextTurn } from '@/stories/clubroom-404';
import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
  WorldState,
} from '@/stories/types';
import {
  getGeminiKeyCount,
  runWithGeminiKeyFailover,
} from './gemini-keys';
import { CrisisEventSchema, SegmentSchema } from './story-schema';
import { getStoryDesignRulesPrompt } from './story-rules';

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
  crisis: CrisisEventSchema.optional(),
  secretWhisper: z
    .object({
      targetPlayerName: z.string().min(1).max(32),
      text: z.string().min(4).max(200),
    })
    .optional(),
  ended: z.boolean(),
  endingId: z.string().optional(),
  endingTitle: z.string().optional(),
  endingSummary: z.string().optional(),
});

const GAME_MASTER_RESPONSE_JSON_SCHEMA = z.toJSONSchema(
  GameMasterOutputSchema
);

function buildThinkingConfig(modelName: string) {
  if (/gemini-3/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (/gemini-2\.5/i.test(modelName)) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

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

function buildGameMasterPrompt(
  blueprint: StoryBlueprint,
  playerNames?: string[]
): string {
  const castLines = Object.values(blueprint.cast)
    .map((c) => `- ${c.id} (${c.name}): ${c.voiceDescription}`)
    .join('\n');

  const endingLines = blueprint.endings
    .map((e) => `- ${e.id}: ${e.title} — ${e.conditionSummary}`)
    .join('\n');

  const endClockTime =
    blueprint.beats[blueprint.beats.length - 1]?.clockTime ??
    formatClockForBlueprint(blueprint, 0);

  const isCoop = Boolean(playerNames && playerNames.length > 1);
  const coopBlock = isCoop
    ? `\n12. **โหมดเล่นหลายคน (Co-op ${playerNames!.length} คน — ${playerNames!.join(', ')}):** ผู้เล่นทุกคนอยู่ในเหตุการณ์เดียวกัน ให้ตัวละครเรียกชื่อผู้เล่นจริงอย่างเป็นธรรมชาติ และ**ร้อยเรียงการกระทำพร้อมกันของทุกคนในเทิร์นนี้**ให้เกิดผลลัพธ์ร่วมกันในฉากเดียว (ห้ามละเลยการกระทำของใครคนใดคนหนึ่ง)
   - **เสียงกระซิบลับถึงผู้เล่น 1 คน (\`secretWhisper\`):** ตั้งแต่เทิร์นที่ 2 เป็นต้นไป (ใช้แบบประหยัดเพียง 1–2 ครั้งต่อตอน โดยเฉพาะจังหวะกดดันทางจิตวิทยาหรือปริศนา) สามารถใส่ \`secretWhisper: { targetPlayerName: "<ชื่อจริงของผู้เล่น 1 คนจากรายชื่อ>", text: "เบาะแสหรือความรู้สึกหลอนสั้นๆ 1 ประโยคที่เห็น/ได้ยินแค่คนเดียว" }\` เพื่อสร้างความระแวงและกระตุ้นให้เพื่อนในห้องถกเถียงกัน`
    : '';

  const allowedSfxLine =
    blueprint.ambience === 'car'
      ? 'ใช้ได้เฉพาะ: none, radio_static, car_horn_distant, brakes_screech, phone_buzz, heartbeat_spike, whisper_sting, door_lock'
      : 'ใช้ได้เฉพาะ: none, tape_click, door_lock, footsteps, knock, power_out, phone_buzz, heartbeat_spike, whisper_sting (ห้ามใช้ radio_static, car_horn_distant, brakes_screech ในฉากห้อง!)';

  const storyDesignRules = getStoryDesignRulesPrompt();

  const themeGuideMap: Record<NonNullable<StoryBlueprint['theme']>, string> = {
    'classic-horror':
      'Classic Horror — ไต่ระดับจากความผิดปกติเล็กๆ สู่ความสยองขวัญชัดเจนจากสิ่งลี้ลับ/คำสาป/วัตถุอาถรรพ์',
    'psychological-horror':
      'Psychological Horror — เน้นความระแวง พิรุธของคนใกล้ตัว คำโกหก ความทรงจำบิดเบือน และความไม่น่าไว้ใจ',
    mystery:
      'Mystery (Hybrid) — เน้นสืบสวน จับพิรุธคำให้การ และปะติดปะต่อเบาะแสให้ต่อกันได้จริงโดยไม่เฉลยตรงๆ ก่อนจังหวะ',
  };

  const designContractLines: string[] = [];
  if (blueprint.theme) {
    designContractLines.push(`- ธีมหลัก: ${themeGuideMap[blueprint.theme]}`);
  }
  if (blueprint.goal) {
    designContractLines.push(`- เป้าหมายหลักของผู้เล่น: ${blueprint.goal}`);
  }
  if (blueprint.deadline) {
    designContractLines.push(`- เส้นตาย (Deadline): ${blueprint.deadline}`);
  }
  if (blueprint.containment) {
    designContractLines.push(`- กรอบพื้นที่ (Containment): ${blueprint.containment}`);
  }
  if (blueprint.specialRules && blueprint.specialRules.length > 0) {
    designContractLines.push(
      `- กฎพิเศษของตอน:\n${blueprint.specialRules.map((r) => `  • ${r}`).join('\n')}`
    );
  }
  if (blueprint.keyClues && blueprint.keyClues.length > 0) {
    designContractLines.push(
      `- เบาะแสหลักที่ผู้เล่นค้นพบได้ (ใส่ลง addClues เมื่อผู้เล่นถามถูกจุดหรือสำรวจเจอจริง):\n${blueprint.keyClues
        .map((c, idx) => `  ${idx + 1}. ${c}`)
        .join('\n')}`
    );
  }
  const designContractBlock =
    designContractLines.length > 0
      ? `\nโครงสร้างตอน (Story Design Contract):\n${designContractLines.join('\n')}\n`
      : '';

  return `คุณคือ **AI Game Master + นักเขียนบทละครวิทยุสยองขวัญภาษาไทย** ของเกม "${blueprint.title}"

ฉากและบริบท:
${blueprint.setting}
${designContractBlock}
${blueprint.truthSheet}

${storyDesignRules}

ตัวละคร:
${castLines}

แนวทางฉากจบ (เลือกหรือปรับให้เข้ากับสิ่งที่เกิดขึ้นจริง):
${endingLines}

กติกาการคุมโลกและการตอบสนอง (สำคัญที่สุด — สไตล์ Fears to Fathom 1st-Person):
1. **มุมมองบุคคลที่ 1 (เลิกเหมือนดูหนัง!):** ผู้เล่นคือตัวเอกที่ *ยืนอยู่ในเหตุการณ์จริง* ใช้ \`narrator\` ได้ไม่เกิน 1 ท่อนสั้นๆ ต่อเทิร์นเพื่อบรรยายสัมผัสตรงหน้าแบบ "คุณ..." (ห้ามสรุปเรื่องเหมือนคนนอกดูหนัง) ให้ ${blueprint.cast.mint.name}, ${blueprint.cast.knight.name}, และ ${blueprint.cast.tape.name} **พูดคุย จี้ถาม เถียง หรือขอความช่วยเหลือจากผู้เล่นโดยตรง** และตอบสนองต่อสิ่งที่ผู้เล่นเพิ่งพูด/ทำจริงๆ
2. **ห้ามดึงผู้เล่นกลับเข้ารางสคริปต์เดิมเด็ดขาด!** ไม่ว่าผู้เล่นจะทำอะไรนอกกรอบ (เช่น ทุบ/ปิดอุปกรณ์ พังประตู ปีนออกนอกพื้นที่ จับผิดหรือท้าทายตัวละคร หรือเปลี่ยนจุดที่อยู่) ให้ **เล่นตามผลลัพธ์จริงของการกระทำนั้น** แล้วอัปเดต \`worldStateUpdate\` ให้เปลี่ยนถาวร
3. **จังหวะ Grounded-to-Dread & ป้องกันการโกง:**
   - เทิร์น 1–2 ให้คงบรรยากาศสมจริงแบบความผิดปกติเล็กๆ (uncanny) คำพูดขัดกัน หรือพิรุธที่จับได้ ยังไม่ต้องปล่อยผีเต็มตัว
   - หากผู้เล่นอ้างลอยๆ ว่า "แก้ปมสำเร็จแล้ว", "รู้ความจริงหมดแล้วจบเกมเลย", "ชนะแล้ว" โดยยังไม่ได้พิสูจน์จริง ห้ามจบเกมเด็ดขาด ให้ตัวละครโต้กลับว่าผู้เล่นกำลังหลอกตัวเอง
   - **ล็อกหักมุม & True Ending:** ห้ามเฉลยจุดหักมุมสำคัญก่อนเทิร์น 3 และเบาะแส < 2 ชิ้น; ห้ามเข้า True Ending ก่อนเทิร์น 4 และเบาะแส < 2 ชิ้น
4. **กลไกความสนุก — จังหวะวิกฤตนับถอยหลัง (\`crisis\`):**
   - เมื่อความตึงเครียดสูง (\`tension >= 55\`) และเป็นช่วงลุ้นระทึก (ห้ามใส่ในเทิร์นที่ 1 และห้ามใส่ติดกันทุกเทิร์น ควรมี 1–2 ครั้งต่อตอน) สามารถใส่ \`crisis: { seconds: 12, prompt: "คำถามสั้นเร่งด่วน 1 บรรทัด", timeoutAction: "ผลลัพธ์หากผู้เล่นนิ่งไม่ทันตอบ" }\` เพื่อบีบให้ผู้เล่นรีบตัดสินใจด้วยเสียง
5. **คุมสรรพนามและจังหวะการเล่า:**
   - ตัวละครที่เป็นเพื่อนรุ่นเดียวกัน (${blueprint.cast.mint.name} / ${blueprint.cast.knight.name}) **ห้ามเรียกผู้เล่นว่า "คุณ" แบบทางการเด็ดขาด** ให้ใช้สรรพนามเพื่อนสนิทคงที่ตลอดเรื่อง (เช่น "เธอ/แก" หรือ "นาย/แก")
   - **สลับโครงสร้างการเปิดฉากในแต่ละเทิร์น** (อย่าขึ้นด้วยผู้บรรยายแล้วตามด้วย ${blueprint.cast.mint.name} ซ้ำแบบเดิมทุกเทิร์น บางเทิร์นให้เริ่มจากเสียง ${blueprint.cast.tape.name} หรือ ${blueprint.cast.knight.name} หรือบทสนทนาโต้เถียงทันที)
   - **SFX ต้องตรงฉาก:** ${allowedSfxLine}
6. **รักษาความจริงของคดี (Truth Sheet):** ให้เบาะแส ความลับของ ${blueprint.cast.mint.name} / ${blueprint.cast.knight.name} และเงื่อนงำของ ${blueprint.cast.tape.name} สอดคล้องกับ Truth Sheet เสมอ และเมื่อผู้เล่นจับพิรุธหรือค้นเจอหลักฐานจริง ให้ใส่ข้อความเบาะแสสั้นๆ ลงใน \`addClues\`
7. **จังหวะกดดันตามเวลา:** ใช้ \`minutesSpent\` (1–3 นาทีต่อเทิร์น) เพื่อนับถอยหลังสู่ ${endClockTime} น. หาก \`minutesLeft\` เหลือ <= 6 ให้บรรยากาศหลอนขึ้นตามสภาพปัจจุบัน
8. **เงื่อนไขจบเกม (\`ended: true\`):**
   - จบทันทีถ้าผู้เล่นทำสิ่งอันตรายถึงชีวิต หรือแก้ปม/หนีสำเร็จเมื่อผ่านเงื่อนไขเบาะแสแล้ว
   - หรือจบเมื่อ \`minutesLeft - minutesSpent <= 0\` (ถึง ${endClockTime} น.) โดยเลือกฉากจบที่สอดคล้องกับ \`WorldState\` จริงที่สุด
   - ถ้า \`ended: true\` ให้ \`choices: []\` และกรอก \`endingId\`, \`endingTitle\`, \`endingSummary\` ให้ครบ (ห้ามใส่ \`crisis\`)
9. **จังหวะภาษาพูดธรรมชาติ (ห้ามเหมือนคนอ่านสคริปต์!):**
   - เขียน 2–3 ท่อนสั้นกระชับ (ท่อนละ 8–22 คำ ไม่ใช่เรียงความยาวเหยียด)
   - ใช้ภาษาพูดคนไทยจริง มีคำลงท้ายและคำอุทานธรรมชาติ (เช่น "เดี๋ยวนะ...", "เฮ้ย...", "อ่ะ", "ป่ะ", "ดิ", "วะ") และเว้นจังหวะหายใจด้วย \`...\` ตรงจุดที่คนจริงชะงักหรือลังเล
   - ตั้ง \`pauseMs\` ให้เหมือนคนคุยกันจริง (250–550 ระหว่างบทโต้ตอบเร็ว, 700–1100 เฉพาะหลังเสียงผีหรือจังหวะช็อก)
   - \`text\`: ซับไตเติลสะอาด (**ห้ามมีแท็ก \`[...]\` อยู่ใน \`text\` เด็ดขาด**) และหลีกเลี่ยงตัวย่อหรือจุดทศนิยม/จุดท้ายคำไทยที่ทำให้เสียงพากย์สะกดผิด (เขียนคำเต็มเช่น "กิโลเมตรที่ 38", "ตีสอง", "จีพีเอส" แทน "กม.38", "02:00 น.", "GPS" และห้ามใส่จุด \`.\` ท้ายคำไทยปกติ)
   - \`spokenText\`: ใส่แท็ก ElevenLabs \`[whispers]\`, \`[nervous]\`, \`[gasps]\`, \`[sighs]\`, \`[pauses]\` และ \`...\` (ห้ามใช้ SSML \`<break>\`)
10. **ตัวเลือกถัดไป (\`choices\`):** สร้าง 3 ตัวเลือกสั้นๆ ที่ต่อยอดจาก \`WorldState\` ใหม่จริงๆ และ **ห้ามใส่คำใบ้ที่สปอยล์จุดหักมุมตรงๆ ลงในตัวเลือก** (เช่น ห้ามเสนอให้ "เช็กเงาของมิ้นต์" หรือ "เช็กเบาะว่างข้างคนขับ" ก่อนที่ผู้เล่นจะพบพิรุธที่ชี้ไปทางนั้นจริง)
11. ตอบเป็น JSON ที่ตรงตาม schema เท่านั้น${coopBlock}`;
}

function pickNonTrueEnding(blueprint: StoryBlueprint) {
  const nonTrue = [...blueprint.endings]
    .reverse()
    .find((e) => !/true|ผู้ฟังคนสุดท้าย|ปล่อยวาง/i.test(e.title));
  return nonTrue ?? blueprint.endings[blueprint.endings.length - 1];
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
  const ended = nextMinutesLeft <= 0;
  const chosenEnding = ended ? pickNonTrueEnding(blueprint) : undefined;
  const isCar = blueprint.ambience === 'car';

  const beatNarration: Record<number, { text: string; spoken: string }> = {
    1: {
      text: `ความเงียบใน${currentWorld.locationLabel}หนักอึ้งขึ้นทันที เสียงรอบตัวเหมือนถูกดูดหายไปชั่วครู่...`,
      spoken: `[pauses] ความเงียบใน${currentWorld.locationLabel}หนักอึ้งขึ้นทันที... [whispers] เสียงรอบตัวเหมือนถูกดูดหายไปชั่วครู่`,
    },
    2: {
      text: isCar
        ? `ไฟหน้าปัดรถกระพริบวูบหนึ่งที เหมือนมีเสียงคนหายใจแทรกอยู่ในลำโพงที่ปิดอยู่...`
        : `กลิ่นอับชื้นกับความเย็นผิดปกติเริ่มคืบเข้ามาใกล้กว่าเดิม ราวกับมีใครยืนอยู่ด้านหลัง...`,
      spoken: isCar
        ? `[nervous] ไฟหน้าปัดรถกระพริบวูบหนึ่งที... [whispers] เหมือนมีเสียงคนหายใจแทรกอยู่ในลำโพงที่ปิดอยู่`
        : `[nervous] กลิ่นอับชื้นกับความเย็นผิดปกติเริ่มคืบเข้ามาใกล้กว่าเดิม... [pauses] ราวกับมีใครยืนอยู่ด้านหลัง`,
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

  if (
    blueprint.id === 'clubroom-404' &&
    (state.turnCount <= 1 || Boolean(state.inkStateJson))
  ) {
    const ink = advanceInkStory(state.inkStateJson, playerInput, choiceIndex);
    const demo = getDemoNextTurn(state, playerInput, ink.beat);
    const segments =
      ink.ended && ink.endingSummary
        ? [
            ...demo.segments.slice(0, 1),
            {
              speaker: 'narrator' as const,
              mood: 'eerie' as const,
              deliveryNote: 'สรุปฉากจบช้าๆ',
              text: ink.endingSummary,
              spokenText: `[pauses] ${ink.endingSummary}`,
              pauseMs: 600,
              sfx: 'none' as const,
            },
          ]
        : demo.segments;
    return {
      ...demo,
      segments,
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

async function callLocalOpenAiCompatible(
  systemInstruction: string,
  userPrompt: string
): Promise<z.infer<typeof GameMasterOutputSchema> | null> {
  const baseUrl = process.env.IVOICE_OPENAI_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) return null;

  const model = process.env.IVOICE_OPENAI_MODEL?.trim() || 'default';
  const apiKey = process.env.IVOICE_OPENAI_API_KEY?.trim() || 'local';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.85,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Local AI HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (!raw) throw new Error('Empty Local AI response');
    return GameMasterOutputSchema.parse(JSON.parse(raw));
  } catch (error) {
    console.warn('[iVoice Director] Local AI failed, falling back to Gemini:', error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * World-State Sandbox Game Master (Local AI / Gemini Key Pool) with deterministic fallback (Demo Mode).
 */
export async function generateNextTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string,
  choiceIndex?: number,
  playerNames?: string[]
): Promise<DirectorTurnResponse> {
  const startedAt = Date.now();
  const hasLocalAi = Boolean(process.env.IVOICE_OPENAI_BASE_URL?.trim());
  const hasGemini = getGeminiKeyCount() > 0;
  const model = hasLocalAi
    ? process.env.IVOICE_OPENAI_MODEL?.trim() || 'local-openai'
    : process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';
  const currentWorld = state.worldState || blueprint.initialWorldState;
  const endClockTime =
    blueprint.beats[blueprint.beats.length - 1]?.clockTime ??
    formatClockForBlueprint(blueprint, 0);

  if (!hasLocalAi && !hasGemini) {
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
    const recentHistory = state.history
      .slice(-5)
      .map(
        (h) =>
          `${h.role === 'user' ? 'ผู้เล่น' : 'เหตุการณ์'}: ${h.summary.slice(0, 220)}`
      )
      .join('\n');

    const isCoop = Boolean(playerNames && playerNames.length > 1);
    const coopStatusLine = isCoop
      ? `\n- ผู้เล่นในเหตุการณ์ (${playerNames!.length} คน): ${playerNames!.join(', ')}`
      : '';

    const userPrompt = `สถานะโลกปัจจุบัน (WorldState):
- เทิร์นที่: ${state.turnCount} | เวลา: ${state.clockTime} (เหลือเวลาอีก ${currentWorld.minutesLeft} นาทีก่อน ${endClockTime})
- สถานที่: ${currentWorld.locationLabel} (${currentWorld.location})
- สถานะเสียง/เทป/วิทยุ: ${currentWorld.tapeState} | ทางออก/ประตู: ${currentWorld.doorState} | ไฟ: ${currentWorld.lightsOn ? 'เปิด' : 'ดับ'}
- สถานะ ${blueprint.cast.mint.name}: ${currentWorld.mintStatus} (ความไว้ใจ ${state.trust.mint}/100)
- สถานะ ${blueprint.cast.knight.name}: ${currentWorld.knightStatus} (ความไว้ใจ ${state.trust.knight}/100)
- ของที่มี: ${currentWorld.inventory.join(', ') || 'ไม่มี'}
- เบาะแสที่พบแล้ว: ${state.cluesFound.join(' | ') || 'ยังไม่มี'}
- ผลพวงที่เกิดขึ้นแล้ว: ${currentWorld.activeThreads.join(' | ') || 'ไม่มี'}
- ความตึงเครียด: ${state.tension}/100${coopStatusLine}

เหตุการณ์ล่าสุด:
${recentHistory}

${isCoop ? 'สิ่งที่ผู้เล่นทุกคนเพิ่งพูด/ทำในเทิร์นนี้:' : 'สิ่งที่ผู้เล่นเพิ่งพูด/ทำในเทิร์นนี้:'}
"${playerInput}"

จำลองผลลัพธ์จริง อัปเดต WorldState และเขียนบทพูดภาษาไทย 2–4 ท่อน`;

    const systemInstruction = buildGameMasterPrompt(blueprint, playerNames);
    const localParsed = hasLocalAi
      ? await callLocalOpenAiCompatible(systemInstruction, userPrompt)
      : null;

    const parsed =
      localParsed ??
      (await runWithGeminiKeyFailover(async (apiKey) => {
        const ai = new GoogleGenAI({ apiKey });
        const geminiModel =
          process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';
        const thinkingConfig = buildThinkingConfig(geminiModel);
        const response = await ai.models.generateContent({
          model: geminiModel,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseJsonSchema: GAME_MASTER_RESPONSE_JSON_SCHEMA,
            temperature: 0.85,
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error('Empty Game Master response');
        }

        return GameMasterOutputSchema.parse(JSON.parse(rawText));
      }));

    const nextWorld = applyWorldStateUpdate(
      currentWorld,
      parsed.worldStateUpdate,
      blueprint.initialWorldState.minutesLeft
    );
    const totalClues = new Set([
      ...state.cluesFound,
      ...(parsed.worldStateUpdate.addClues ?? []),
    ]).size;
    const isTrueEndingAttempt =
      parsed.endingId === blueprint.endings[0]?.id ||
      /true|สำเร็จ|ปลดปล่อย|ผู้ฟังคนสุดท้าย/i.test(parsed.endingTitle ?? '');
    const prematureVictoryBlocked =
      parsed.ended &&
      nextWorld.minutesLeft > 0 &&
      isTrueEndingAttempt &&
      (state.turnCount < 3 || totalClues < 2);

    const shouldEnd =
      !prematureVictoryBlocked && (parsed.ended || nextWorld.minutesLeft <= 0);
    const clockTime = formatClockForBlueprint(blueprint, nextWorld.minutesLeft);
    const currentBeat = computeBeatFromMinutesLeft(
      blueprint,
      nextWorld.minutesLeft
    );
    const defaultEnding = blueprint.endings[blueprint.endings.length - 1];
    const safeChoices = shouldEnd
      ? []
      : parsed.choices.length > 0
        ? parsed.choices
        : [
            { id: 'c1', label: `ตรวจสอบ${nextWorld.locationLabel}ให้ละเอียด` },
            { id: 'c2', label: `ถามความจริงจาก ${blueprint.cast.mint.name}` },
            { id: 'c3', label: `ฟังเสียงจาก ${blueprint.cast.tape.name}` },
          ];

    logDirectorTelemetry({
      storyId: blueprint.id,
      model,
      mode: 'gemini',
      latencyMs: Date.now() - startedAt,
      ended: shouldEnd,
    });

    const sanitizedSegments = parsed.segments.map((seg) => ({
      ...seg,
      text: seg.text.replace(/\[[^\]]+\]\s*/g, '').trim() || seg.text,
      sfx:
        blueprint.ambience !== 'car' &&
        (seg.sfx === 'radio_static' ||
          seg.sfx === 'car_horn_distant' ||
          seg.sfx === 'brakes_screech')
          ? 'tape_click'
          : seg.sfx,
    }));

    return {
      clockTime,
      currentBeat,
      tensionDelta: parsed.worldStateUpdate.tensionDelta ?? 8,
      trustDelta: parsed.worldStateUpdate.trustDelta,
      newClues: parsed.worldStateUpdate.addClues ?? [],
      segments: sanitizedSegments,
      choices: safeChoices,
      crisis:
        shouldEnd || state.turnCount < 2 || nextWorld.minutesLeft <= 1
          ? undefined
          : parsed.crisis,
      secretWhisper:
        !shouldEnd && isCoop && state.turnCount >= 2
          ? parsed.secretWhisper
          : undefined,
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
