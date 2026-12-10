import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildFallbackCustomBlueprint,
  generateCustomEpisode,
  sanitizeGeneratedBlueprint,
} from '@/lib/ai/episode-generator';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';

const generateContentMock = vi.fn();

vi.mock('@google/genai', () => {
  return {
    ThinkingLevel: { MINIMAL: 'MINIMAL', LOW: 'LOW' },
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: generateContentMock,
      };
    },
  };
});

describe('episode-generator', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('produces a fallback custom blueprint that strictly passes StoryBlueprintSchema with coherent Truth Sheet and goal pinned', () => {
    const longPrompt =
      'ติดอยู่ในโรงพยาบาลร้างชั้นเจ็ดตอนตีสองพร้อมเพื่อนสนิทที่ดูเหมือนจะจำทางออกได้ทุกซอกทุกมุมอย่างน่าสงสัย';
    const bp = buildFallbackCustomBlueprint('custom-test-1', longPrompt);

    const parsed = StoryBlueprintSchema.safeParse(bp);
    expect(parsed.success, parsed.success ? '' : parsed.error.message).toBe(true);
    expect(bp.initialWorldState.activeThreads[0]).toContain('เป้าหมาย:');
    expect(bp.initialWorldState.locationLabel).not.toBe(longPrompt.slice(0, 30));
    expect(bp.truthSheet).toMatch(/ต้นตอ|ผู้ก่อเหตุ|ความจริง/);
  });

  it('strips [...] tags from openingSegments.text, filters car SFX from non-car episodes, and passes StoryBlueprintSchema', async () => {
    process.env.GEMINI_API_KEY = 'mock-gemini-key';

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        title: 'ลิฟต์ค้างชั้นสิบสาม',
        subtitle: 'Stuck on Floor 13',
        theme: 'psychological-horror',
        goal: 'หาทางเปิดประตูลิฟต์และจับผิดคนในลิฟต์ก่อนอากาศหมดใน 01:15 น.',
        deadline: '15 นาที (01:00 → 01:15 น.) ก่อนระบบไฟสำรองจะตัด',
        containment: 'ลิฟต์ค้างระหว่างชั้น 12 และ 13 ประตูเปิดไม่ออกและสัญญาณมือถืออับ',
        specialRules: [
          'เรื่องนี้ไม่มีผี ความน่ากลัวมาจากผู้โดยสารในลิฟต์',
          'การกดปุ่มฉุกเฉินซ้ำๆ จะทำให้ไฟสำรองลดเร็วขึ้น',
        ],
        keyClues: [
          'บัตรพนักงานของเจนหมดอายุไปตั้งแต่ปีก่อน',
          'ช่างอาคารแจ้งว่ามีคนกดสวิตช์หยุดฉุกเฉินจากในลิฟต์',
          'กล้องวงจรปิดบันทึกภาพคนถือประแจขึ้นลิฟต์มาก่อนคุณ',
        ],
        setting: '01:00 น. ลิฟต์ขนของอาคารสำนักงานเก่าที่ค้างอยู่กลางปล่องชั้น 13',
        premise: 'คุณติดอยู่ในลิฟต์กับเพื่อนร่วมงานที่ดูสงบผิดปกติหลังไฟดับ',
        openingSummary: '01:00 ลิฟต์ค้างชั้น 13 พร้อมสัญญาณอินเตอร์คอมจากช่างอาคาร',
        ambience: 'room',
        truthSheet: 'ความจริง 1. เจนเป็นคนกดหยุดลิฟต์เองเพื่อยึดแฟลชไดรฟ์หลักฐาน 2. ช่างอาคารกำลังหาทางดึงลิฟต์ลง',
        initialWorldState: {
          location: 'elevator_cabin',
          locationLabel: 'ลิฟต์ชั้น 13',
          tapeState: 'stopped',
          doorState: 'locked',
          lightsOn: false,
          mintStatus: 'ยืนพิงผนังลิฟต์อย่างใจเย็น',
          knightStatus: 'รอสายที่แผงอินเตอร์คอมช่าง',
          inventory: ['มือถือ (แบต 20%)', 'บัตรพนักงาน'],
          activeThreads: ['เป้าหมาย: หาทางออกจากลิฟต์ก่อน 01:15 น.'],
          minutesLeft: 15,
        },
        cast: {
          narrator: {
            id: 'narrator',
            name: 'ผู้บรรยาย',
            gender: 'male',
            role: 'Narrator',
            voiceName: 'Charon',
            voiceDescription: 'ทุ้ม นิ่ง',
            register: 'narrator',
            dspProfile: 'room_human',
          },
          mint: {
            id: 'mint',
            name: 'เจน',
            gender: 'female',
            role: 'เพื่อนร่วมงาน',
            voiceName: 'Aoede',
            voiceDescription: 'นิ่ง สุขุม',
            register: 'peer',
            dspProfile: 'room_human',
          },
          knight: {
            id: 'knight',
            name: 'พี่ต้น',
            gender: 'male',
            role: 'ช่างประจำตึก',
            voiceName: 'Fenrir',
            voiceDescription: 'เสียงผ่านอินเตอร์คอม',
            register: 'senior_polite',
            dspProfile: 'intercom',
          },
          tape: {
            id: 'tape',
            name: 'ระบบประกาศลิฟต์',
            gender: 'female',
            role: 'เสียงอัตโนมัติในลิฟต์',
            voiceName: 'Kore',
            voiceDescription: 'เย็นชา ไร้อารมณ์',
            register: 'mysterious',
            dspProfile: 'intercom',
          },
        },
        beats: [
          { beat: 1, clockTime: '01:00', title: 'ลิฟต์ค้าง', goal: 'รับรู้สถานการณ์' },
          { beat: 2, clockTime: '01:05', title: 'พิรุธแรก', goal: 'จับผิดคนในลิฟต์' },
          { beat: 3, clockTime: '01:10', title: 'เสียงจากปล่อง', goal: 'หาหลักฐาน' },
          { beat: 4, clockTime: '01:15', title: 'เปิดประตู', goal: 'ตัดสินใจครั้งสุดท้าย' },
        ],
        endings: [
          { id: 'end_true', title: 'ความจริงเปิดเผย (True Ending)', conditionSummary: 'จับผิดเจนและออกจากลิฟต์ได้' },
          { id: 'end_survive', title: 'หนีรอด (Survival Ending)', conditionSummary: 'หนีออกมาได้แต่ไม่รู้ความจริง' },
          { id: 'end_bad', title: 'ไฟดับสนิท (Bad Ending)', conditionSummary: 'ติดอยู่ในลิฟต์จนหมดสติ' },
        ],
        openingSegments: [
          {
            speaker: 'narrator',
            mood: 'tense',
            deliveryNote: 'ช้าและอึดอัด',
            text: '[pauses] ตีหนึ่งตรง ลิฟต์กระตุกหยุดกลางอากาศ',
            spokenText: '[pauses] ตีหนึ่งตรง ลิฟต์กระตุกหยุดกลางอากาศ',
            pauseMs: 500,
            sfx: 'brakes_screech',
          },
          {
            speaker: 'mint',
            mood: 'calm',
            deliveryNote: 'นิ่งเกินปกติ',
            text: '[whispers] ใจเย็นๆ นะ เดี๋ยวไฟก็คงมา',
            spokenText: '[whispers] ใจเย็นๆ นะ เดี๋ยวไฟก็คงมา',
            pauseMs: 450,
            sfx: 'car_horn_distant',
          },
        ],
        openingChoices: [
          { id: 'c1', label: 'กดปุ่มอินเตอร์คอมเรียกช่าง' },
          { id: 'c2', label: 'หันไปถามเจนว่ากดปุ่มอะไรไปเมื่อกี้' },
        ],
      }),
    });

    const { blueprint, mode } = await generateCustomEpisode('ลิฟต์ค้างชั้น 13');
    expect(mode).toBe('gemini');
    const validated = StoryBlueprintSchema.safeParse(blueprint);
    expect(validated.success, validated.success ? '' : validated.error.message).toBe(true);
    for (const seg of blueprint.openingTurn.segments) {
      expect(seg.text).not.toMatch(/\[[^\]]+\]/);
      expect(seg.sfx).not.toBe('brakes_screech');
      expect(seg.sfx).not.toBe('car_horn_distant');
    }
  });

  it('repairs drifted Gemini JSON via sanitizeGeneratedBlueprint and honors CustomEpisodeOptions instead of falling back to demo', async () => {
    process.env.GEMINI_API_KEY = 'mock-gemini-key';

    // Deliberately drifted payload: invalid sfx, out-of-range pauseMs, missing register, custom names/duration
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        title: 'โรงพยาบาลร้างชั้นเจ็ด',
        subtitle: 'Ward 7',
        theme: 'invalid-theme-value',
        goal: 'หาทางลงลิฟต์และรอดจากเงาในตึกก่อนหมดเวลา',
        deadline: '10 นาที',
        containment: 'บันไดหนีไฟถูกล็อกโซ่จากด้านนอกและไฟดับทั้งชั้น',
        specialRules: ['ห้ามส่องไฟฉายไปที่กระจก'],
        keyClues: ['แฟ้มคนไข้ปี 2560 หายไปจากเคาน์เตอร์'],
        setting: '01:00 น. โถงผู้ป่วยในชั้น 7 โรงพยาบาลร้าง',
        premise: 'คุณกับเพื่อนแอบเข้ามาถ่ายคลิปแต่ประตูโถงล็อกเอง',
        openingSummary: '01:00 ประตูโถงชั้น 7 ปิดล็อกเอง',
        ambience: 'room',
        truthSheet: 'ความจริง 1. แพรวเคยทำงานที่นี่และซ่อนหลักฐานสำคัญไว้ในห้องเก็บยา',
        initialWorldState: {
          location: 'ward_7',
          locationLabel: 'โถงชั้น 7',
          tapeState: 'playing',
          doorState: 'locked',
          lightsOn: false,
          mintStatus: 'ถือกล้องสั่นๆ',
          knightStatus: 'รออยู่ด้านล่างผ่านวิทยุสื่อสาร',
          inventory: ['กล้องวิดีโอ'],
          activeThreads: ['ประตูโถงล็อกเอง'],
          minutesLeft: 99,
        },
        cast: {
          narrator: { id: 'narrator', name: 'ผู้บรรยาย', gender: 'male', role: 'Narrator', voiceName: 'Charon', voiceDescription: 'ทุ้มต่ำ' },
          mint: { id: 'mint', name: 'มิ้นต์', gender: 'female', role: 'เพื่อนร่วมทีม', voiceName: 'Aoede', voiceDescription: 'เสียงสั่น' },
          knight: { id: 'knight', name: 'ก้อง', gender: 'male', role: 'คนเฝ้ารถ', voiceName: 'Fenrir', voiceDescription: 'จริงจัง' },
          tape: { id: 'tape', name: 'เสียงประกาศ', gender: 'female', role: 'ลำโพงโถง', voiceName: 'Kore', voiceDescription: 'ซ่าก้อง' },
        },
        beats: [
          { beat: 1, clockTime: '01:00', title: 'เข้าโถง', goal: 'รับรู้ว่าประตูถูกล็อก' },
          { beat: 2, clockTime: '01:05', title: 'เสียงเตียงเข็น', goal: 'พบเบาะแสแรก' },
          { beat: 3, clockTime: '01:10', title: 'ทางออก', goal: 'ตัดสินใจก่อนหมดเวลา' },
        ],
        endings: [
          { id: 'e1', title: 'รอดพร้อมหลักฐาน (True Ending)', conditionSummary: 'เปิดโปงความจริง' },
          { id: 'e2', title: 'หนีรอด (Survival Ending)', conditionSummary: 'ฝ่าออกไปได้' },
          { id: 'e3', title: 'ติดอยู่ในวอร์ด (Bad Ending)', conditionSummary: 'หนีไม่ทัน' },
        ],
        openingSegments: [
          {
            speaker: 'narrator',
            mood: 'eerie',
            deliveryNote: 'ช้า',
            text: '[pauses] เสียงประตูกระแทกปิดดังลั่นกลางโถงชั้นเจ็ด',
            spokenText: '[pauses] เสียงประตูกระแทกปิดดังลั่นกลางโถงชั้นเจ็ด',
            pauseMs: 25,
            sfx: 'glass_shatter_not_in_enum',
          },
          {
            speaker: 'mint',
            mood: 'panic',
            deliveryNote: 'สั่น',
            text: 'เมื่อกี้มีใครปิดประตูวะ',
            spokenText: '[nervous] เมื่อกี้มีใครปิดประตูวะ',
            pauseMs: 9999,
            sfx: 'none',
          },
        ],
        openingChoices: [
          { id: 'c1', label: 'ลองผลักประตูโถง' },
          { id: 'c2', label: 'เปิดวิทยุเรียกก้อง' },
        ],
      }),
    });

    const sanitizedPreview = sanitizeGeneratedBlueprint('{"title":"สั้น"}', {
      prompt: 'ทดสอบซ่อม JSON',
      durationMinutes: 20,
    });
    expect(sanitizedPreview).toBeTruthy();

    const result = await generateCustomEpisode({
      prompt: 'โรงพยาบาลร้างชั้น 7',
      theme: 'classic-horror',
      durationMinutes: 10,
      mintName: 'แพรว',
      startingInventory: ['มีดพับ'],
      specialRule: 'ห้ามส่องไฟฉายใส่กระจก',
    });

    expect(result.mode).toBe('gemini');
    expect(result.blueprint.theme).toBe('classic-horror');
    expect(result.blueprint.initialWorldState.minutesLeft).toBe(10);
    expect(result.blueprint.cast.mint.name).toBe('แพรว');
    expect(result.blueprint.initialWorldState.inventory).toContain('มีดพับ');
    expect(result.blueprint.openingTurn.segments[0].pauseMs).toBeGreaterThanOrEqual(150);
    expect(result.blueprint.openingTurn.segments[0].sfx).toBe('none');
    expect(result.blueprint.openingTurn.segments[1].pauseMs).toBeLessThanOrEqual(2000);
    expect(StoryBlueprintSchema.safeParse(result.blueprint).success).toBe(true);
  });

  it('retries on transient Gemini failure before falling back to demo with fallbackReason', async () => {
    process.env.GEMINI_API_KEY = 'mock-gemini-key';
    generateContentMock
      .mockResolvedValueOnce({ text: 'not valid json {{{' })
      .mockResolvedValue({ text: '' });

    const result = await generateCustomEpisode({
      prompt: 'รถไฟขบวนสุดท้าย',
      durationMinutes: 20,
      mintName: 'มายด์',
    });

    expect(generateContentMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(result.mode).toBe('demo');
    expect(result.fallbackReason).toContain('Empty episode generator response');
    expect(result.blueprint.initialWorldState.minutesLeft).toBe(20);
    expect(result.blueprint.cast.mint.name).toBe('มายด์');
  });
});
