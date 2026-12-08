import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type { StoryBlueprint } from '@/stories/types';
import {
  getGeminiKeyCount,
  runWithGeminiKeyFailover,
} from './gemini-keys';
import {
  CastMemberSchema,
  SegmentSchema,
  StoryBeatSchema,
  StoryEndingSchema,
  StoryThemeSchema,
  WorldStateSchema,
} from './story-schema';
import { getStoryDesignRulesPrompt } from './story-rules';

const GeneratedBlueprintSchema = z.object({
  title: z.string().min(2),
  subtitle: z.string().min(2),
  theme: StoryThemeSchema,
  goal: z.string().min(5),
  deadline: z.string().min(5),
  containment: z.string().min(10),
  specialRules: z.array(z.string().min(4)).min(1).max(4),
  keyClues: z.array(z.string().min(4)).min(3).max(4),
  setting: z.string().min(10),
  premise: z.string().min(10),
  openingSummary: z.string().min(5),
  ambience: z.enum(['room', 'car']),
  truthSheet: z.string().min(20),
  initialWorldState: WorldStateSchema,
  cast: z.object({
    narrator: CastMemberSchema,
    mint: CastMemberSchema,
    knight: CastMemberSchema,
    tape: CastMemberSchema,
  }),
  beats: z.array(StoryBeatSchema).min(3).max(6),
  endings: z.array(StoryEndingSchema).min(3).max(5),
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

function buildGeneratorPrompt(userPrompt: string): string {
  const storyDesignRules = getStoryDesignRulesPrompt();
  return `คุณคือผู้สร้างบทละครวิทยุสยองขวัญภาษาไทย (Project iVoice)
จงสร้าง StoryBlueprint ที่เล่นได้ทันทีจากไอเดียของผู้เล่น: "${userPrompt}"

${storyDesignRules}

ข้อกำหนดสำคัญ (ต้องตรงตาม JSON schema ทุกช่อง):
1. theme: เลือก 1 ธีมหลักให้ชัด ('classic-horror' | 'psychological-horror' | 'mystery')
2. goal & deadline: กำหนดเป้าหมายหลักที่ผู้เล่นเข้าใจตั้งแต่เทิร์น 1 และเส้นตาย 15 นาทีให้ชัด
3. containment & specialRules: ระบุเหตุผลที่ยังหนีออกไปง่ายๆ ไม่ได้ และกฎพิเศษ/ราคาของการกระทำเสี่ยง 2-3 ข้อ
4. keyClues: เบาะแสหลัก 3-4 ชิ้นที่หาได้จากการซักถามหรือสำรวจจริง (ห้ามเฉลยตรงๆ ตั้งแต่ต้น)
5. cast ต้องมีครบ 4 คีย์คือ narrator, mint, knight, tape (แต่ละตัวมี id ตรงกับคีย์, gender เป็น 'male' หรือ 'female', voiceName เป็น 'Charon' | 'Aoede' | 'Fenrir' | 'Kore')
   - narrator: ผู้บรรยาย (male, Charon)
   - mint: เพื่อนหรือคนใกล้ตัวที่อยู่ในเหตุการณ์ (female, Aoede)
   - knight: บุคคลที่สามที่ติดต่อเข้ามาหรือซ่อนความลับ (male, Fenrir)
   - tape: เสียงปริศนา/เทป/วิทยุ/ระบบสื่อสารในเรื่อง (female, Kore)
6. ambience: เลือก 'car' ถ้าเหตุการณ์อยู่ในรถ/บนถนน หรือ 'room' ถ้าอยู่ในอาคาร/ห้อง/ลิฟต์/โรงพยาบาล
7. initialWorldState:
   - minutesLeft: 15
   - tapeState: 'playing' | 'stopped'
   - doorState: 'locked' | 'forced_open' | 'barricaded'
   - lightsOn: true หรือ false ตามฉาก
   - inventory: ของติดตัวสมจริง 2-3 ชิ้น
   - activeThreads: ปมเริ่มต้น 2-3 ข้อ (ข้อแรกต้องระบุเป้าหมายหลักชัดเจน)
8. beats: 5 ช่วงเวลา (beat 1..5) พร้อม clockTime ที่เดินไปข้างหน้า (เช่น 01:00 -> 01:15)
9. endings: 4 ฉากจบครบ 4 แบบ (True Ending, Survival Ending, Dark Twist, Bad Ending) ที่มี id, title, conditionSummary ชัดเจน
10. truthSheet: ความจริง 5-8 ข้อที่ห้ามขัดแย้ง (สาเหตุของเรื่อง, ความลับของตัวละคร, วัตถุ/สถานที่สำคัญ, วิธีคลี่คลาย)
11. openingSegments: 3 ท่อนสั้นๆ สไตล์ Fears to Fathom (1st-person Grounded Intro) เพื่อไม่ให้ผู้เล่นงง:
   - ท่อน 1 (narrator, mood: 'calm'): บอกชัดใน 1-2 ประโยคว่า "คุณคือใคร อยู่กับใคร ที่ไหน และมาทำภารกิจปกติอะไรคืนนี้"
   - ท่อน 2 (mint, mood: 'tense'): ตัวละครคุยกับ "คุณ" ตรงๆ จากเรื่องปกติแล้วเริ่มสะดุดกับความผิดปกติแรกเล็กๆ พร้อมถามความเห็นคุณ
   - ท่อน 3 (tape, mood: 'eerie'): สัญญาณหรือเสียงปริศนาแรกสั้นๆ (ยังไม่เฉลยผีเต็มตัว)
   แยก text (ซับไตเติลสะอาด) และ spokenText (ใส่แท็ก ElevenLabs เช่น [whispers], [nervous], [pauses], ... ห้ามใช้ <break>)
12. openingChoices: 3 ตัวเลือกสั้นๆ ที่เป็นธรรมชาติและสมจริงสำหรับเริ่มโต้ตอบ

ตอบเป็น JSON เท่านั้น`;
}

function buildFallbackCustomBlueprint(
  id: string,
  userPrompt: string
): StoryBlueprint {
  const isCar = /รถ|ทางด่วน|ขับ|ถนน/.test(userPrompt);
  return {
    id,
    title: userPrompt.slice(0, 48),
    subtitle: 'Custom Tape Episode',
    theme: 'mystery',
    goal: `คลี่คลายความจริงเบื้องหลัง "${userPrompt.slice(0, 40)}" และหาทางออกไปให้ได้ก่อน 01:15 น.`,
    deadline: '15 นาที (01:00 → 01:15 น.) ก่อนที่สัญญาณและทางออกจะถูกปิดตาย',
    containment: isCar
      ? 'รถวิ่งอยู่บนถนนเปลี่ยวตอนดึกที่ไม่มีรถคันอื่นและสัญญาณขาดๆ หายๆ หากพยายามหักหลบหรือฝ่าออกไปแบบไม่ระวังอาจเกิดอุบัติเหตุ'
      : 'ทางออกหลักถูกล็อกจากด้านในและสัญญาณมือถืออ่อนมาก หากพังทางออกหนีไปโดยไม่แก้ปม เสียงปริศนาจะยังคงตามติดกลับไป',
    specialRules: [
      'การทำลายอุปกรณ์สื่อสารไม่ทำให้เสียงปริศนาหายไป แต่จะย้ายไปดังผ่านมือถือหรือจุดใกล้ตัวแทน',
      'ทุกการกระทำเสี่ยงหรือส่งเสียงดังจะเพิ่มความตึงเครียดและทำให้เพื่อนร่วมทางระแวงมากขึ้น',
    ],
    keyClues: [
      'คำพูดของมินขัดแย้งกับเวลาที่เกิดเหตุเมื่อหนึ่งปีก่อน',
      'สายโทรเข้าจากก้องเผยข้อมูลสำคัญที่ถูกปกปิดไว้ในพื้นที่นี้',
      'บันทึกหรือวัตถุตกหล่นในฉากยืนยันว่าใครเป็นคนเริ่มเหตุการณ์ทั้งหมด',
    ],
    setting: `01:00 น. ท่ามกลางบรรยากาศของ "${userPrompt}" ที่เงียบผิดปกติและเหมือนมีบางอย่างกำลังจับตาดูอยู่`,
    premise: `คุณติดอยู่ในสถานการณ์ "${userPrompt}" พร้อมเสียงปริศนาที่แทรกเข้ามาทางเครื่องบันทึกเสียงและเพื่อนร่วมทางที่ดูเหมือนกำลังปิดบังบางอย่าง`,
    ambience: isCar ? 'car' : 'room',
    openingSummary: `01:00 เริ่มต้นเหตุการณ์ "${userPrompt}" พร้อมเสียงปริศนาที่ดังขึ้นในความมืด`,
    truthSheet: `ความจริงของเรื่อง "${userPrompt}":
1. เหตุการณ์นี้เคยเกิดขึ้นซ้ำแล้วเมื่อหนึ่งปีก่อน แต่ถูกปกปิดไว้
2. เพื่อนร่วมทาง (มิน) รู้เบาะแสบางอย่างแต่กลัวเกินกว่าจะพูดตรงๆ
3. เสียงปริศนา (เสียงบันทึก) พยายามเตือนไม่ให้เปิดเผยความลับของคืนนั้น
4. ผู้ติดต่อจากภายนอก (ก้อง) กำลังหาทางช่วยหรือกำลังล่อให้ติดกับ ขึ้นอยู่กับการซักถาม
5. การตัดสินใจของผู้เล่นก่อน 01:15 น. จะกำหนดว่าความจริงถูกเปิดเผยหรือถูกกลบฝัง`,
    initialWorldState: {
      location: 'starting_zone',
      locationLabel: userPrompt.slice(0, 30),
      tapeState: 'playing',
      doorState: 'locked',
      lightsOn: false,
      mintStatus: 'ยืนนิ่ง มองรอบตัวอย่างระแวง',
      knightStatus: 'สัญญาณขาดๆ หายๆ จากปลายสาย',
      inventory: ['มือถือ (แบต 25%)', 'ไฟฉายขนาดเล็ก'],
      activeThreads: [
        `เหตุการณ์เริ่มต้น: ${userPrompt.slice(0, 50)}`,
        'มีเสียงกระซิบแทรกมาจากลำโพงใกล้ตัว',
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
        voiceDescription: 'ทุ้ม ต่ำ นิ่ง เล่าบรรยากาศชวนขนลุก',
      },
      mint: {
        id: 'mint',
        name: 'มิน',
        gender: 'female',
        role: 'เพื่อนร่วมทาง',
        voiceName: 'Aoede',
        voiceDescription: 'เสียงสั่น รีบพูดเวลาตกใจ และพยายามปิดบังบางอย่าง',
      },
      knight: {
        id: 'knight',
        name: 'ก้อง',
        gender: 'male',
        role: 'เสียงจากปลายสาย',
        voiceName: 'Fenrir',
        voiceDescription: 'นิ่ง สุขุม แต่แฝงความกดดัน',
      },
      tape: {
        id: 'tape',
        name: 'เสียงปริศนา',
        gender: 'female',
        role: 'เสียงลึกลับจากเครื่องบันทึก',
        voiceName: 'Kore',
        voiceDescription: 'เย็นเยียบ ก้อง และใกล้เข้ามาทุกที',
      },
    },
    beats: [
      { beat: 1, clockTime: '01:00', title: 'เสียงแรก', goal: 'รับรู้สถานการณ์ผิดปกติ' },
      { beat: 2, clockTime: '01:04', title: 'รอยแยก', goal: 'พบเบาะแสแรกจากคนรอบตัว' },
      { beat: 3, clockTime: '01:08', title: 'สายแทรก', goal: 'ได้รับข้อมูลขัดแย้งจากปลายสาย' },
      { beat: 4, clockTime: '01:12', title: 'เผชิญหน้า', goal: 'ตัดสินใจก่อนเวลาหมด' },
      { beat: 5, clockTime: '01:15', title: 'บทสรุป', goal: 'ปิดฉากตามการกระทำของผู้เล่น' },
    ],
    endings: [
      {
        id: 'ending_truth',
        title: 'ความจริงที่ถูกเปิดเผย (True Ending)',
        conditionSummary: 'รวบรวมเบาะแสและกล้าเผชิญหน้ากับความจริงจนรอดออกมาได้ก่อน 01:15 น.',
      },
      {
        id: 'ending_escape',
        title: 'หนีรอดแบบไร้คำตอบ (Survival Ending)',
        conditionSummary: 'ฝ่าทางออกหนีออกมาได้ทันเวลา แต่ความจริงยังคงถูกปิดตายและตามหลอกหลอน',
      },
      {
        id: 'ending_dark_twist',
        title: 'คนที่อยู่ข้างคุณ (Dark Twist)',
        conditionSummary: 'เชื่อผิดคนจนถึง 01:15 น. และพบความจริงที่น่าขนลุกเกี่ยวกับเพื่อนร่วมทาง',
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
          text: `เวลา 01:00 น. คุณกำลังเผชิญหน้ากับ "${userPrompt}" ความเงียบงันรอบตัวถูกฉีกด้วยเสียงซ่าจากลำโพง...`,
          spokenText: `[pauses] เวลาตีหนึ่งตรง... คุณกำลังเผชิญหน้ากับ ${userPrompt}... [whispers] ความเงียบงันรอบตัวถูกฉีกด้วยเสียงซ่าจากลำโพง`,
          pauseMs: 550,
          sfx: isCar ? 'radio_static' : 'tape_click',
        },
        {
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'กระซิบอย่างตื่นตระหนก',
          text: 'อย่าเพิ่งขยับนะ... ได้ยินเสียงนั่นไหม เหมือนมันกำลังเรียกชื่อเราอยู่เลย',
          spokenText: '[nervous] อย่าเพิ่งขยับนะ... ได้ยินเสียงนั่นไหม... เหมือนมันกำลังเรียกชื่อเราอยู่เลย',
          pauseMs: 500,
          sfx: 'none',
        },
      ],
      choices: [
        { id: 'c1', label: 'เปิดไฟฉายสำรวจรอบตัวทันที' },
        { id: 'c2', label: 'หันไปถามมินว่ารู้อะไรเกี่ยวกับที่นี่' },
        { id: 'c3', label: 'เงียบฟังเสียงจากลำโพงต่อ' },
      ],
      ended: false,
      mode: 'demo',
    },
  };
}

export async function generateCustomEpisode(
  prompt: string
): Promise<{ blueprint: StoryBlueprint; mode: 'gemini' | 'demo' }> {
  const startedAt = Date.now();
  const id = `custom-${Date.now().toString(36)}`;
  const model = process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';

  if (getGeminiKeyCount() === 0) {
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

    const parsed = await runWithGeminiKeyFailover(async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model,
        contents: `สร้างตอนใหม่จากธีมนี้: "${prompt}"`,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseJsonSchema: GENERATED_BLUEPRINT_JSON_SCHEMA,
          temperature: 0.9,
        },
      });
      const rawText = response.text?.trim();
      if (!rawText) throw new Error('Empty episode generator response');
      return GeneratedBlueprintSchema.parse(JSON.parse(rawText));
    });

    const firstClock = parsed.beats[0]?.clockTime || '01:00';
    const blueprint: StoryBlueprint = {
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
        segments: parsed.openingSegments,
        choices: parsed.openingChoices,
        ended: false,
        mode: 'gemini',
      },
    };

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
        fallbackReason: error instanceof Error ? error.message.slice(0, 120) : 'unknown_error',
      })
    );
    return { blueprint, mode: 'demo' };
  }
}
