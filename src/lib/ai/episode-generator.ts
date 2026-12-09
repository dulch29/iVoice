import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import type { SfxCue, StoryBlueprint } from '@/stories/types';
import {
  getGeminiKeyCount,
  runWithGeminiKeyFailover,
} from './gemini-keys';
import {
  AmbientProfileSchema,
  CastMemberSchema,
  SegmentSchema,
  StoryBeatSchema,
  StoryEndingSchema,
  StoryThemeSchema,
  WorldStateSchema,
} from './story-schema';
import { getStoryDesignRulesPrompt } from './story-rules';

const GENERATOR_TIMEOUT_MS = 18_000;
const CAR_ONLY_SFX = new Set<SfxCue>([
  'car_horn_distant',
  'brakes_screech',
  'gps_chime',
]);

const GeneratedBlueprintSchema = z.object({
  title: z.string().min(2).max(200),
  subtitle: z.string().min(2).max(200),
  theme: StoryThemeSchema,
  goal: z.string().min(5).max(400),
  deadline: z.string().min(5).max(200),
  containment: z.string().min(10).max(1000),
  specialRules: z.array(z.string().min(4).max(300)).min(1).max(6),
  keyClues: z.array(z.string().min(4).max(300)).min(3).max(6),
  setting: z.string().min(10).max(1000),
  premise: z.string().min(10).max(1000),
  openingSummary: z.string().min(5).max(500),
  ambience: AmbientProfileSchema,
  truthSheet: z.string().min(20).max(4000),
  initialWorldState: WorldStateSchema,
  cast: z.object({
    narrator: CastMemberSchema,
    mint: CastMemberSchema,
    knight: CastMemberSchema,
    tape: CastMemberSchema,
  }),
  beats: z.array(StoryBeatSchema).min(3).max(8),
  endings: z.array(StoryEndingSchema).min(3).max(6),
  openingSegments: z.array(SegmentSchema).min(2).max(4),
  openingChoices: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
      })
    )
    .min(2)
    .max(3),
});

const GENERATED_BLUEPRINT_JSON_SCHEMA = z.toJSONSchema(GeneratedBlueprintSchema);

function buildThinkingConfig(modelName: string) {
  if (/gemini-3/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (/gemini-2\.5/i.test(modelName)) {
    return { thinkingBudget: 0 };
  }
  return undefined;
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

function stripMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function buildGeneratorPrompt(userPrompt: string): string {
  const storyDesignRules = getStoryDesignRulesPrompt();
  return `คุณคือผู้สร้างบทเกมเสียงภาษาไทยแบบโต้ตอบได้ (Project iVoice — รองรับทั้งระทึกขวัญ สืบสวน จับผิดคนในกลุ่ม สยองขวัญ และปั่นประสาทชุลมุน)
จงสร้าง StoryBlueprint ที่เล่นได้ทันทีจากไอเดียของผู้เล่น: "${userPrompt}"

${storyDesignRules}

ข้อกำหนดสำคัญ (ต้องตรงตาม JSON schema ทุกช่อง):
1. theme: เลือก 1 ธีมหลักให้ชัด ('classic-horror' | 'psychological-horror' | 'mystery' | 'social-thriller' | 'panic-comedy') — หากไอเดียเกี่ยวกับฆาตกรรมในกลุ่ม ปล้นแผนพัง หรือจับผิดคนโกหกให้เลือก 'social-thriller' (ห้ามใส่ผี), หากเกี่ยวกับแก๊งล่าท้าผี/ความโลภ/หักหลังชุลมุนให้เลือก 'panic-comedy'
2. goal & deadline: กำหนดเป้าหมายหลักที่ผู้เล่นเข้าใจตั้งแต่เทิร์น 1 และเส้นตาย 15 นาทีให้ชัด
3. containment & specialRules: ระบุเหตุผลที่ยังหนีออกไปง่ายๆ ไม่ได้ และกฎพิเศษ/ราคาของการกระทำเสี่ยง 2-3 ข้อ
4. keyClues: เบาะแสหลัก 3-4 ชิ้นที่หาได้จากการซักถามหรือสำรวจจริง (ห้ามเฉลยตรงๆ ตั้งแต่ต้น)
5. cast ต้องมีครบ 4 คีย์คือ narrator, mint, knight, tape (แต่ละตัวมี id ตรงกับคีย์, gender เป็น 'male' หรือ 'female', voiceName เป็น 'Charon' | 'Aoede' | 'Fenrir' | 'Kore', พร้อม register และ dspProfile ที่เข้ากับบทบาท):
   - narrator: ผู้บรรยายมุมมองบุคคลที่ 1 (male, Charon, register: 'narrator', dspProfile: 'room_human')
   - mint: ตัวละครหลักที่อยู่ร่วมเหตุการณ์กับผู้เล่น — ออกแบบบุคลิกให้หลากหลายตามเรื่อง เช่น เพื่อนร่วมงานที่ใจเย็นเกินเหตุ พี่น้อง คนแปลกหน้า หรือผู้ร่วมชะตากรรม (female, Aoede)
   - knight: บุคคลที่สามที่มีบทบาทสำคัญในฉากหรือภายนอก — ไม่จำเป็นต้องเป็นสายโทรเข้าเสมอไป อาจเป็นเจ้าหน้าที่ ช่างอาคาร ยาม หรือพยานในพื้นที่ (male, Fenrir)
   - tape: แหล่งเสียง/หลักฐานเสียงในเรื่อง — ปรับให้ตรงบริบท เช่น เครื่องบันทึกเสียง วิทยุ อินเตอร์คอม ระบบประกาศ ลำโพงกล้องวงจรปิด หรือข้อความฝากเสียง (female, Kore)
6. ambience: เลือก 'car' (ในรถ/บนถนน), 'condo' (คอนโด/อพาร์ตเมนต์/อาคารพักอาศัย), หรือ 'room' (ห้องเรียน/โรงพยาบาล/ลิฟต์/อาคารปิด)
7. initialWorldState:
   - minutesLeft: 15
   - tapeState: 'playing' | 'stopped'
   - doorState: 'locked' | 'forced_open' | 'barricaded'
   - lightsOn: true หรือ false ตามฉาก
   - inventory: ของติดตัวสมจริง 2-3 ชิ้น
   - activeThreads: ปมเริ่มต้น 2-3 ข้อ (ข้อแรกต้องขึ้นต้นด้วย "เป้าหมาย: ..." ให้ชัดเจน)
8. beats: 5 ช่วงเวลา (beat 1..5) พร้อม clockTime ที่เดินไปข้างหน้า (เช่น 01:00 -> 01:15)
9. endings: 4 ฉากจบครบ 4 แบบ (True Ending, Survival Ending, Dark Twist, Bad Ending) ที่มี id, title, conditionSummary ชัดเจน
10. truthSheet: ความจริง 5-8 ข้อที่ห้ามขัดแย้ง (ระบุต้นตอเหตุการณ์ ผู้ก่อเหตุ/ความลับของแต่ละตัวละคร วัตถุสำคัญ และวิธีคลี่คลายชัดเจน)
11. openingSegments: 3 ท่อนสั้นๆ สไตล์ Fears to Fathom (1st-person Grounded Intro) เพื่อไม่ให้ผู้เล่นงง:
   - ท่อน 1 (narrator, mood: 'calm'): บอกชัดใน 1-2 ประโยคว่า "คุณคือใคร อยู่กับใคร ที่ไหน และมาทำภารกิจปกติอะไรคืนนี้"
   - ท่อน 2 (mint, mood: 'tense'): ตัวละครคุยกับ "คุณ" ตรงๆ จากเรื่องปกติแล้วเริ่มสะดุดกับความผิดปกติแรกเล็กๆ พร้อมถามความเห็นคุณ
   - ท่อน 3 (tape หรือ knight, mood: 'eerie'): สัญญาณหรือเสียงปริศนาแรกสั้นๆ (ยังไม่เฉลยจุดหักมุมเต็มตัว)
   แยก text (ซับไตเติลสะอาด ห้ามมีแท็ก [...]) และ spokenText (คงคำพูดเดียวกับ text แต่ใส่แท็ก ElevenLabs เช่น [whispers], [nervous], [pauses], ... ห้ามใช้ <break>)
12. openingChoices: 3 ตัวเลือกสั้นๆ ที่เป็นธรรมชาติและสมจริงสำหรับเริ่มโต้ตอบ

ตอบเป็น JSON เท่านั้น`;
}

function cleanShortTitle(userPrompt: string): string {
  const cleaned = userPrompt.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 48) return cleaned || 'ค่ำคืนปริศนาหลังตีหนึ่ง';
  const cut = cleaned.slice(0, 48);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace >= 20 ? cut.slice(0, lastSpace) : cut).trim();
}

export function buildFallbackCustomBlueprint(
  id: string,
  userPrompt: string
): StoryBlueprint {
  const isCar = /รถ|ทางด่วน|ขับ|ถนน/.test(userPrompt);
  const isCondo = /คอนโด|หอพัก|ห้องพัก|อพาร์ตเมนต์|โรงแรม/.test(userPrompt);
  const ambience: StoryBlueprint['ambience'] = isCar
    ? 'car'
    : isCondo
      ? 'condo'
      : 'room';
  const safeTitle = cleanShortTitle(userPrompt);
  const locationLabel = isCar
    ? 'ห้องโดยสารรถ · ถนนสายเปลี่ยว'
    : isCondo
      ? 'ห้องพักชั้นบน · กลางดึก'
      : 'จุดเกิดเหตุหลัก · อาคารปิดตาย';

  const goalText = `เปิดโปงความจริงเบื้องหลังเหตุการณ์คืนนี้และหาทางออกจาก${locationLabel}ให้ปลอดภัยก่อน 01:15 น.`;

  return {
    id,
    title: safeTitle,
    subtitle: 'Custom Episode',
    theme: 'mystery',
    goal: goalText,
    deadline: '15 นาที (01:00 → 01:15 น.) ก่อนที่ทางออกและสัญญาณช่วยเหลือจะถูกตัดขาด',
    containment: isCar
      ? 'รถวิ่งอยู่บนถนนเปลี่ยวตอนดึกท่ามกลางฝนตกหนัก ไม่มีรถคันอื่นและสัญญาณขาดๆ หายๆ หากหักหลบหรือฝ่าออกไปแบบไม่ระวังอาจเกิดอุบัติเหตุร้ายแรง'
      : 'ทางออกหลักถูกล็อกระบบจากด้านในและสัญญาณมือถืออ่อนมาก หากฝ่าออกไปโดยไม่เก็บหลักฐานสำคัญ ผู้ก่อเหตุจะยังลอยนวลและตามคุกคามต่อได้',
    specialRules: [
      'การทำลายอุปกรณ์สื่อสารไม่ได้ทำให้ปัญหาหายไป แต่จะตัดช่องทางขอความช่วยเหลือและเพิ่มความเสี่ยงทันที',
      'ทุกการกระทำเสี่ยงหรือส่งเสียงดังจะเพิ่มความตึงเครียดและทำให้คนรอบข้างเริ่มระวังตัวมากขึ้น',
    ],
    keyClues: [
      'คำให้การของมินเรื่องเวลาที่มาถึงขัดแย้งกับบันทึกการใช้งานประตูเมื่อ 20 นาทีก่อน',
      'ข้อความเสียงที่ก้องส่งมาจากภายนอกระบุว่ามีคนจงใจตัดระบบแจ้งเตือนเพื่อปกปิดหลักฐานเมื่อหนึ่งปีก่อน',
      'เครื่องบันทึกเสียงที่ซ่อนอยู่ในพื้นที่เก็บคำสารภาพของตัวการที่แท้จริงไว้อย่างชัดเจน',
    ],
    setting: `01:00 น. บรรยากาศเงียบผิดปกติภายใน${locationLabel} ท่ามกลางสถานการณ์ "${safeTitle}" ที่ทุกอย่างดูเหมือนถูกจัดฉากไว้ล่วงหน้า`,
    premise: `คุณติดอยู่ในเหตุการณ์ "${safeTitle}" โดยมีมินอยู่ด้วยและมีข้อความเตือนจากก้องที่ขัดแย้งกับคำพูดของคนตรงหน้าอย่างน่าสงสัย`,
    ambience,
    openingSummary: `01:00 เริ่มต้นเหตุการณ์ "${safeTitle}" ภายใน${locationLabel} พร้อมสัญญาณเตือนที่ขัดแย้งกับคำพูดของคนใกล้ตัว`,
    truthSheet: `ความจริงที่ห้ามขัดแย้ง (Truth Sheet):
1. ต้นตอและผู้ก่อเหตุ: เมื่อหนึ่งปีก่อนเกิดเหตุปกปิดหลักฐานสำคัญในพื้นที่นี้ โดย "มิน" เป็นหนึ่งในผู้ร่วมรู้เห็นที่แอบย้อนกลับมาคืนนี้เพื่อทำลายเครื่องบันทึกเสียงหลักฐานก่อนจะถูกเปิดเผย
2. ความลับของมิน: มินแกล้งทำเป็นติดอยู่ในสถานการณ์เดียวกันกับคุณเพื่อถ่วงเวลาและเบี่ยงเบนความสนใจไม่ให้คุณค้นพบเครื่องบันทึกเสียง
3. ความจริงของก้อง: "ก้อง" เป็นพยานจากภายนอกที่พยายามติดต่อเข้ามาเตือนผ่านสายสัญญาณที่ขาดๆ หายๆ เขาไม่ได้หลอกคุณ แต่ไม่รู้ว่ามินยืนฟังอยู่ข้างคุณ
4. บทบาทของเสียงบันทึก: เครื่องบันทึกเสียงที่ถูกเปิดทิ้งไว้เก็บหลักฐานเสียงสนทนาในคืนเกิดเหตุเมื่อหนึ่งปีก่อนซึ่งระบุชื่อผู้ก่อเหตุชัดเจน
5. วิธีคลี่คลายก่อน 01:15 น.: หากผู้เล่นจับพิรุธคำให้การของมิน เก็บหลักฐานจากเครื่องบันทึกเสียง และประสานกับก้องได้ทันก่อน 01:15 น. จะเปิดโปงความจริงและรอดออกมาได้อย่างปลอดภัย`,
    initialWorldState: {
      location: isCar ? 'car_cabin' : 'main_room',
      locationLabel,
      tapeState: 'playing',
      doorState: 'locked',
      lightsOn: false,
      mintStatus: 'ยืนนิ่ง มองรอบตัวอย่างระแวงและพยายามคุมสถานการณ์',
      knightStatus: 'รอการตอบกลับผ่านสายสัญญาณที่ขาดๆ หายๆ',
      inventory: ['มือถือ (แบต 25%)', 'ไฟฉายขนาดเล็ก'],
      activeThreads: [
        `เป้าหมาย: ${goalText}`,
        'มีสัญญาณเสียงบันทึกปริศนาดังแทรกขึ้นมาในพื้นที่',
      ],
      minutesLeft: 15,
    },
    cast: {
      narrator: {
        id: 'narrator',
        name: 'ผู้บรรยาย',
        gender: 'male',
        role: 'Narrator',
        voiceName: 'Charon',
        voiceDescription: 'ทุ้ม ต่ำ นิ่ง เล่าบรรยากาศชวนระแวง',
        register: 'narrator',
        dspProfile: 'room_human',
      },
      mint: {
        id: 'mint',
        name: 'มิน',
        gender: 'female',
        role: 'เพื่อนร่วมเหตุการณ์',
        voiceName: 'Aoede',
        voiceDescription: 'พูดเร็วเวลาถูกจี้ถาม พยายามเบี่ยงเบนประเด็นอย่างแนบเนียน',
        register: 'peer',
        dspProfile: 'room_human',
      },
      knight: {
        id: 'knight',
        name: 'ก้อง',
        gender: 'male',
        role: 'ผู้ติดต่อจากภายนอก',
        voiceName: 'Fenrir',
        voiceDescription: 'นิ่ง สุขุม จริงจัง ผ่านสายสัญญาณที่ขาดๆ หายๆ',
        register: 'senior_polite',
        dspProfile: isCondo ? 'intercom' : 'phone_call',
      },
      tape: {
        id: 'tape',
        name: 'เสียงบันทึกหลักฐาน',
        gender: 'female',
        role: 'คลิปเสียงจากคืนเกิดเหตุเมื่อหนึ่งปีก่อน',
        voiceName: 'Kore',
        voiceDescription: 'ชัดสลับซ่า ก้องและกดดัน',
        register: 'mysterious',
        dspProfile: isCar ? 'car_radio' : 'digital_recorder',
      },
    },
    beats: [
      { beat: 1, clockTime: '01:00', title: 'สัญญาณแรก', goal: 'รับรู้สถานการณ์ผิดปกติและเป้าหมายหลัก' },
      { beat: 2, clockTime: '01:04', title: 'รอยแยก', goal: 'พบพิรุธแรกจากคำพูดของมินหรือพื้นที่รอบตัว' },
      { beat: 3, clockTime: '01:08', title: 'สายแทรก', goal: 'ได้รับข้อมูลขัดแย้งจากก้องและเครื่องบันทึกเสียง' },
      { beat: 4, clockTime: '01:12', title: 'เผชิญหน้า', goal: 'ตัดสินใจก่อนเส้นตาย 01:15 น.' },
      { beat: 5, clockTime: '01:15', title: 'บทสรุป', goal: 'ปิดฉากตามหลักฐานและการตัดสินใจของผู้เล่น' },
    ],
    endings: [
      {
        id: 'ending_truth',
        title: 'ความจริงที่ถูกเปิดเผย (True Ending)',
        conditionSummary: 'รวบรวมหลักฐานและเปิดโปงแผนการของมินร่วมกับก้องได้สำเร็จก่อน 01:15 น.',
      },
      {
        id: 'ending_escape',
        title: 'หนีรอดแบบไร้คำตอบ (Survival Ending)',
        conditionSummary: 'ฝ่าทางออกหนีออกมาได้ทันเวลา แต่หลักฐานถูกทำลายและผู้ก่อเหตุยังคงลอยนวล',
      },
      {
        id: 'ending_dark_twist',
        title: 'คนที่อยู่ข้างคุณ (Dark Twist)',
        conditionSummary: 'เชื่อคำโกหกของมินจนถึง 01:15 น. และพลาดท่าถูกปิดปากพร้อมหลักฐาน',
      },
      {
        id: 'ending_silence',
        title: 'กลืนหายไปในความมืด (Bad Ending)',
        conditionSummary: 'ตัดสินใจเสี่ยงอันตรายสุดโต่งหรือปล่อยให้เวลาหมดโดยไม่คลี่คลายปม',
      },
    ],
    openingTurn: {
      clockTime: '01:00',
      currentBeat: 1,
      tensionDelta: 0,
      newClues: [],
      segments: [
        {
          speaker: 'narrator',
          mood: 'eerie',
          deliveryNote: 'เล่าช้า ทิ้งจังหวะให้บรรยากาศกดดัน',
          text: `เวลาตีหนึ่งตรง ภายใน${locationLabel} ความเงียบงันรอบตัวถูกฉีกด้วยเสียงซ่าจากอุปกรณ์บันทึกเสียงที่เปิดทำงานเอง`,
          spokenText: `[pauses] เวลาตีหนึ่งตรง... ภายใน${locationLabel} ความเงียบงันรอบตัวถูกฉีกด้วยเสียงซ่าจากอุปกรณ์บันทึกเสียงที่เปิดทำงานเอง`,
          pauseMs: 550,
          sfx: isCar ? 'radio_static' : isCondo ? 'intercom_buzz' : 'tape_click',
        },
        {
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'กระซิบอย่างตื่นตระหนก',
          text: 'อย่าเพิ่งขยับนะ... ได้ยินเสียงนั่นไหม เหมือนมีคนเปิดอะไรทิ้งไว้แถวนี้เลย',
          spokenText:
            '[nervous] อย่าเพิ่งขยับนะ... ได้ยินเสียงนั่นไหม เหมือนมีคนเปิดอะไรทิ้งไว้แถวนี้เลย',
          pauseMs: 500,
          sfx: 'none',
        },
      ],
      choices: [
        { id: 'c1', label: 'เปิดไฟฉายสำรวจรอบตัวทันที' },
        { id: 'c2', label: 'หันไปถามมินว่ารู้อะไรเกี่ยวกับที่นี่' },
        { id: 'c3', label: 'เงียบฟังเสียงจากอุปกรณ์บันทึกเสียงต่อ' },
      ],
      ended: false,
      mode: 'demo',
    },
  };
}

function normalizeGeneratedBlueprint(
  id: string,
  parsed: z.infer<typeof GeneratedBlueprintSchema>,
  mode: 'gemini' | 'demo'
): StoryBlueprint {
  const firstClock = parsed.beats[0]?.clockTime || '01:00';
  const sanitizedSegments = parsed.openingSegments.map((seg) => ({
    ...seg,
    text: seg.text.replace(/\[[^\]]+\]\s*/g, '').trim() || seg.text,
    sfx:
      parsed.ambience !== 'car' && seg.sfx && CAR_ONLY_SFX.has(seg.sfx)
        ? 'none'
        : seg.sfx,
  }));

  const rawThreads = [...parsed.initialWorldState.activeThreads];
  if (rawThreads.length === 0 || !rawThreads[0].includes('เป้าหมาย')) {
    rawThreads.unshift(`เป้าหมาย: ${parsed.goal.slice(0, 180)}`);
  }

  return {
    id,
    title: parsed.title,
    subtitle: parsed.subtitle,
    theme: parsed.theme,
    goal: parsed.goal,
    deadline: parsed.deadline,
    containment: parsed.containment,
    specialRules: parsed.specialRules,
    keyClues: parsed.keyClues,
    setting: parsed.setting,
    premise: parsed.premise,
    openingSummary: parsed.openingSummary,
    ambience: parsed.ambience,
    truthSheet: parsed.truthSheet,
    initialWorldState: {
      ...parsed.initialWorldState,
      activeThreads: rawThreads.slice(0, 20),
      minutesLeft: 15,
    },
    cast: parsed.cast,
    beats: parsed.beats,
    endings: parsed.endings,
    openingTurn: {
      clockTime: firstClock,
      currentBeat: 1,
      tensionDelta: 0,
      newClues: [],
      segments: sanitizedSegments,
      choices: parsed.openingChoices,
      ended: false,
      mode,
    },
  };
}

async function callLocalOpenAiEpisodeGenerator(
  systemPrompt: string,
  userPrompt: string
): Promise<z.infer<typeof GeneratedBlueprintSchema> | null> {
  const baseUrl = process.env.IVOICE_OPENAI_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) return null;

  const model = process.env.IVOICE_OPENAI_MODEL?.trim() || 'default';
  const apiKey = process.env.IVOICE_OPENAI_API_KEY?.trim() || 'local';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GENERATOR_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.9,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `สร้างตอนใหม่จากธีมนี้: "${userPrompt}"` },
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
    if (!raw) throw new Error('Empty Local AI episode generator response');
    return GeneratedBlueprintSchema.parse(JSON.parse(stripMarkdownFences(raw)));
  } catch (error) {
    console.warn('[iVoice Generator] Local AI failed, falling back to Gemini:', error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateCustomEpisode(
  prompt: string
): Promise<{ blueprint: StoryBlueprint; mode: 'gemini' | 'demo' }> {
  const startedAt = Date.now();
  const id = `custom-${Date.now().toString(36)}`;
  const hasLocalAi = Boolean(process.env.IVOICE_OPENAI_BASE_URL?.trim());
  const hasGemini = getGeminiKeyCount() > 0;
  const model = hasLocalAi
    ? process.env.IVOICE_OPENAI_MODEL?.trim() || 'local-openai'
    : process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';

  if (!hasLocalAi && !hasGemini) {
    const blueprint = buildFallbackCustomBlueprint(id, prompt);
    console.info(
      JSON.stringify({
        event: 'episode.generate',
        storyId: id,
        model,
        mode: 'demo',
        latencyMs: Date.now() - startedAt,
        fallbackReason: 'missing_api_key',
      })
    );
    return { blueprint, mode: 'demo' };
  }

  try {
    const systemPrompt = buildGeneratorPrompt(prompt);
    const localParsed = hasLocalAi
      ? await callLocalOpenAiEpisodeGenerator(systemPrompt, prompt)
      : null;

    const parsed =
      localParsed ??
      (await runWithGeminiKeyFailover(async (apiKey) => {
        const ai = new GoogleGenAI({ apiKey });
        const geminiModel =
          process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';
        const thinkingConfig = buildThinkingConfig(geminiModel);
        const response = await withTimeout(
          ai.models.generateContent({
            model: geminiModel,
            contents: `สร้างตอนใหม่จากธีมนี้: "${prompt}"`,
            config: {
              systemInstruction: systemPrompt,
              responseMimeType: 'application/json',
              responseJsonSchema: GENERATED_BLUEPRINT_JSON_SCHEMA,
              temperature: 0.9,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          }),
          GENERATOR_TIMEOUT_MS,
          'Gemini Episode Generator'
        );
        const rawText = response.text?.trim();
        if (!rawText) throw new Error('Empty episode generator response');
        return GeneratedBlueprintSchema.parse(
          JSON.parse(stripMarkdownFences(rawText))
        );
      }));

    const blueprint = normalizeGeneratedBlueprint(id, parsed, 'gemini');

    console.info(
      JSON.stringify({
        event: 'episode.generate',
        storyId: id,
        model,
        mode: 'gemini',
        latencyMs: Date.now() - startedAt,
      })
    );
    return { blueprint, mode: 'gemini' };
  } catch (error) {
    console.warn('[iVoice Generator] Falling back to template blueprint:', error);
    const blueprint = buildFallbackCustomBlueprint(id, prompt);
    console.info(
      JSON.stringify({
        event: 'episode.generate',
        storyId: id,
        model,
        mode: 'demo',
        latencyMs: Date.now() - startedAt,
        fallbackReason:
          error instanceof Error ? error.message.slice(0, 120) : 'unknown_error',
      })
    );
    return { blueprint, mode: 'demo' };
  }
}
