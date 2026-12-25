import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildFallbackCustomBlueprint,
  generateCustomEpisode,
  sanitizeGeneratedBlueprint,
  shouldResearchPrompt,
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

  it('includes default Paimon companionMode and valid starting sceneMap in demo fallback and honors custom companionName or disable flag', () => {
    const defaultBp = buildFallbackCustomBlueprint('custom-map-default', {
      prompt: 'หนีผีในโรงพยาบาลร้างชั้นเจ็ด',
      startingInventory: ['ไฟฉายกันน้ำ', 'วิทยุสื่อสาร'],
    });

    const parsedDefault = StoryBlueprintSchema.parse(defaultBp);
    expect(parsedDefault.companionMode?.enabled).toBe(true);
    expect(parsedDefault.companionMode?.name).toBe('ไพม่อน');
    expect(parsedDefault.cast.narrator.name).toBe('ไพม่อน');

    const map = parsedDefault.initialWorldState.sceneMap;
    expect(map).toBeDefined();
    expect(map!.nodes.length).toBeGreaterThanOrEqual(2);
    expect(map!.nodes.length).toBeLessThanOrEqual(3);
    expect(map!.edges.length).toBeGreaterThanOrEqual(1);
    expect(map!.items.length).toBeGreaterThanOrEqual(1);
    expect(map!.items.length).toBeLessThanOrEqual(2);
    expect(map!.scoutNodeId).toBeTruthy();
    expect(map!.scoutNote).toContain('ไพม่อน');

    const coords = new Set(map!.nodes.map((n) => `${n.gridX},${n.gridY}`));
    expect(coords.size).toBe(map!.nodes.length);

    // Custom companion name
    const namedBp = StoryBlueprintSchema.parse(
      buildFallbackCustomBlueprint('custom-map-named', {
        prompt: 'ขับรถฝ่าหมอกบนทางด่วนตีสอง',
        enableCompanion: true,
        companionName: 'น้องปุย',
      })
    );
    expect(namedBp.companionMode?.enabled).toBe(true);
    expect(namedBp.companionMode?.name).toBe('น้องปุย');
    expect(namedBp.initialWorldState.sceneMap?.scoutNote).toContain('น้องปุย');

    // Companion disabled
    const noCompBp = StoryBlueprintSchema.parse(
      buildFallbackCustomBlueprint('custom-map-disabled', {
        prompt: 'ติดอยู่ในคอนโดชั้น 19',
        enableCompanion: false,
      })
    );
    expect(noCompBp.companionMode).toBeUndefined();
    expect(noCompBp.cast.narrator.name).toBe('ผู้บรรยาย');
    expect(noCompBp.initialWorldState.sceneMap).toBeDefined();
    expect(noCompBp.initialWorldState.sceneMap!.nodes.length).toBeGreaterThanOrEqual(2);
  });

  it('repairs drifted Gemini sceneMap (colliding coords, broken/disconnected edges, bad node refs) and synthesizes companionMode', async () => {
    process.env.GEMINI_API_KEY = 'mock-gemini-key';

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        title: 'คฤหาสน์ปิดตาย',
        subtitle: 'Locked Manor',
        theme: 'mystery',
        goal: 'หาหลักฐานในห้องใต้ดินและออกจากคฤหาสน์ก่อน 01:15 น.',
        deadline: '15 นาที (01:00 → 01:15 น.)',
        containment: 'ประตูรั้วเหล็กถูกล็อกจากภายนอกและฝนตกหนักจนสัญญาณขาด',
        specialRules: ['ห้ามเปิดไฟโถงใหญ่เกิน 1 นาที'],
        keyClues: [
          'กุญแจทองเหลืองหายไปจากตู้โชว์',
          'รอยเท้าเปื้อนโคลนนำลงห้องใต้ดิน',
          'เทปบันทึกเสียงซ่อนอยู่ในนาฬิกาตั้งพื้น',
        ],
        setting: '01:00 น. โถงกลางคฤหาสน์ไม้เก่าที่เงียบสงัด',
        premise: 'คุณติดอยู่ในคฤหาสน์ปิดตายพร้อมเสียงประหลาดจากชั้นใต้ดิน',
        openingSummary: '01:00 ประตูคฤหาสน์ล็อกเองท่ามกลางพายุฝน',
        ambience: 'room',
        truthSheet:
          'ความจริง 1. พ่อบ้านจงใจล็อกประตูเพื่อซ่อนพินัยกรรม 2. เทปบันทึกเสียงอยู่ในห้องใต้ดิน',
        initialWorldState: {
          location: 'manor_hall',
          locationLabel: 'โถงกลางคฤหาสน์',
          tapeState: 'stopped',
          doorState: 'locked',
          lightsOn: false,
          mintStatus: 'ยืนถือเชิงเทียนอย่างระแวง',
          knightStatus: 'รออยู่นอกรั้วผ่านวิทยุ',
          inventory: ['ไฟฉาย', 'กุญแจสนิม'],
          activeThreads: ['เป้าหมาย: หาหลักฐานและหนีออกก่อน 01:15 น.'],
          minutesLeft: 15,
          // Deliberately drifted sceneMap: colliding (0,0), float coords, self-loop, missing node edge, disconnected node
          sceneMap: {
            currentNodeId: 'non_existent_node',
            nodes: [
              { id: 'manor_hall', label: 'โถงกลางคฤหาสน์', kind: 'room', status: 'hinted', gridX: 0, gridY: 0 },
              { id: 'basement_stairs', label: 'บันไดห้องใต้ดิน', kind: 'invalid_kind', status: 'invalid_status', gridX: 0, gridY: 0 },
              { id: 'study_room', label: 'ห้องหนังสือเก่า', kind: 'landmark', status: 'discovered', gridX: 0.7, gridY: 0.2 },
            ],
            edges: [
              { from: 'manor_hall', to: 'manor_hall' },
              { from: 'manor_hall', to: 'ghost_node' },
            ],
            items: [
              { id: 'it1', name: 'เทปบันทึกเสียง', nodeId: 'ghost_node', status: 'bad_status' },
            ],
            threatNodeId: 'ghost_node',
            scoutNodeId: 'ghost_node',
          },
        },
        cast: {
          narrator: { id: 'narrator', name: 'ผู้บรรยาย', gender: 'male', role: 'Narrator', voiceName: 'Charon', voiceDescription: 'ทุ้ม' },
          mint: { id: 'mint', name: 'พราว', gender: 'female', role: 'เพื่อนสนิท', voiceName: 'Aoede', voiceDescription: 'นิ่ง' },
          knight: { id: 'knight', name: 'นัท', gender: 'male', role: 'คนขับรถ', voiceName: 'Fenrir', voiceDescription: 'เข้ม' },
          tape: { id: 'tape', name: 'เทปเก่า', gender: 'female', role: 'เครื่องเล่นเทป', voiceName: 'Kore', voiceDescription: 'ซ่า' },
        },
        beats: [
          { beat: 1, clockTime: '01:00', title: 'ติดในโถง', goal: 'เริ่มสำรวจ' },
          { beat: 2, clockTime: '01:05', title: 'ลงใต้ดิน', goal: 'หาหลักฐาน' },
          { beat: 3, clockTime: '01:15', title: 'เปิดประตู', goal: 'หนีออก' },
        ],
        endings: [
          { id: 'e1', title: 'เปิดโปงความจริง (True Ending)', conditionSummary: 'ได้หลักฐานครบ' },
          { id: 'e2', title: 'หนีรอด (Survival Ending)', conditionSummary: 'หนีออกได้ทัน' },
          { id: 'e3', title: 'ติดคฤหาสน์ (Bad Ending)', conditionSummary: 'หมดเวลา' },
        ],
        openingSegments: [
          {
            speaker: 'narrator',
            mood: 'eerie',
            deliveryNote: 'ตื่นเต้น',
            text: 'ประตูคฤหาสน์ปิดล็อกลงตรงหน้า',
            spokenText: '[gasps] ประตูคฤหาสน์ปิดล็อกลงตรงหน้า',
            pauseMs: 450,
            sfx: 'door_lock',
          },
          {
            speaker: 'mint',
            mood: 'tense',
            deliveryNote: 'กระซิบ',
            text: 'เราลองเดินไปดูตรงบันไดใต้ดินไหม',
            spokenText: '[whispers] เราลองเดินไปดูตรงบันไดใต้ดินไหม',
            pauseMs: 400,
            sfx: 'none',
          },
        ],
        openingChoices: [
          { id: 'c1', label: 'สำรวจบันไดห้องใต้ดิน' },
          { id: 'c2', label: 'เข้าห้องหนังสือเก่า' },
        ],
      }),
    });

    const { blueprint, mode } = await generateCustomEpisode({
      prompt: 'คฤหาสน์ปิดตาย',
      enableCompanion: true,
      companionName: 'ไพม่อนน้อย',
    });

    expect(mode).toBe('gemini');
    const validated = StoryBlueprintSchema.parse(blueprint);
    expect(validated.companionMode?.enabled).toBe(true);
    expect(validated.companionMode?.name).toBe('ไพม่อนน้อย');

    const map = validated.initialWorldState.sceneMap!;
    expect(map).toBeDefined();
    expect(map.currentNodeId).toBe('manor_hall');
    expect(map.nodes).toHaveLength(3);

    // Every node has unique integer (gridX, gridY)
    const coordKeys = new Set(
      map.nodes.map((n) => {
        expect(Number.isInteger(n.gridX)).toBe(true);
        expect(Number.isInteger(n.gridY)).toBe(true);
        return `${n.gridX},${n.gridY}`;
      })
    );
    expect(coordKeys.size).toBe(map.nodes.length);

    // All nodes are connected from currentNodeId via valid edges
    const nodeIds = new Set(map.nodes.map((n) => n.id));
    for (const edge of map.edges) {
      expect(edge.from).not.toBe(edge.to);
      expect(nodeIds.has(edge.from)).toBe(true);
      expect(nodeIds.has(edge.to)).toBe(true);
    }
    const adj = new Map<string, string[]>();
    for (const id of nodeIds) adj.set(id, []);
    for (const e of map.edges) {
      adj.get(e.from)!.push(e.to);
      adj.get(e.to)!.push(e.from);
    }
    const visited = new Set<string>([map.currentNodeId]);
    const queue = [map.currentNodeId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    expect(visited.size).toBe(map.nodes.length);

    // Invalid item nodeId / status repaired & scout/threat cleaned
    expect(nodeIds.has(map.items[0].nodeId)).toBe(true);
    expect(map.items[0].status).toBe('spotted');
    expect(map.threatNodeId).toBeUndefined();
    expect(map.scoutNodeId && nodeIds.has(map.scoutNodeId)).toBe(true);
    expect(map.scoutNote).toContain('ไพม่อนน้อย');
  });

  it('strips heavy JSON schema bounds for Gemini and drops responseJsonSchema on 400 schema-state retry', async () => {
    process.env.GEMINI_API_KEY = 'mock-gemini-key';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    generateContentMock
      .mockRejectedValueOnce(
        Object.assign(
          new Error(
            '{"error":{"code":400,"message":"The specified schema produces a constraint that has too many states for serving.","status":"INVALID_ARGUMENT"}}'
          ),
          { status: 400 }
        )
      )
      .mockResolvedValueOnce({
        text: JSON.stringify({
          title: 'ผีบนเตียงห้อง 304',
          subtitle: 'The Bed in Room 304',
          theme: 'classic-horror',
          goal: 'หาทางออกจากห้องพักก่อนตีหนึ่งสิบห้าโดยไม่หันไปมองใต้เตียง',
          deadline: '15 นาที',
          containment: 'ประตูล็อกและไฟทางเดินดับสนิท',
          specialRules: ['ห้ามก้มมองใต้เตียงเด็ดขาด'],
          keyClues: ['ผ้าปูที่นอนเปียกน้ำ', 'โน้ตใต้หมอน', 'รอยข่วนที่หัวเตียง'],
          setting: 'ห้องพักหอพักเก่าเวลาตีหนึ่งตรง',
          premise: 'คุณได้ยินเสียงหายใจดังมาจากบนเตียงทั้งที่นอนคนเดียว',
          openingSummary: 'เสียงเตียงลั่นดังขึ้นกลางดึก',
          ambience: 'room',
          truthSheet: 'ความจริง 1. ผู้เช่าเก่าเสียชีวิตบนเตียงนี้ 2. กุญแจซ่อนอยู่หลังกรอบรูป',
        }),
      });

    try {
      const result = await generateCustomEpisode('ผีบนเตียง');
      expect(result.mode).toBe('gemini');
      expect(result.blueprint.title).toBe('ผีบนเตียงห้อง 304');
      expect(generateContentMock).toHaveBeenCalledTimes(2);

      const firstConfig = generateContentMock.mock.calls[0][0].config;
      const schemaJson = JSON.stringify(firstConfig.responseJsonSchema);
      expect(schemaJson).not.toContain('"minLength"');
      expect(schemaJson).not.toContain('"maxLength"');
      expect(schemaJson).not.toContain('"minItems"');
      expect(schemaJson).not.toContain('"maxItems"');
      expect(schemaJson).not.toContain('"pattern"');
      expect(schemaJson).not.toContain('"minimum"');
      expect(schemaJson).not.toContain('"maximum"');

      const secondConfig = generateContentMock.mock.calls[1][0].config;
      expect(secondConfig.responseMimeType).toBe('application/json');
      expect(secondConfig.responseJsonSchema).toBeUndefined();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('uses Google Search grounding for real-world entities (e.g. Hamster Hub) and injects facts into blueprint generation', async () => {
    process.env.GEMINI_API_KEY = 'mock-gemini-key';

    expect(shouldResearchPrompt('ในคืนที่น่ากลัวของ Hamster Hub')).toBe(true);
    expect(shouldResearchPrompt('ผีบนเตียง')).toBe(false);

    generateContentMock
      .mockResolvedValueOnce({
        text: '- Hamster Hub เป็นคอมมูนิตี้และสถาบันสอนเขียนโค้ด ทำเกม และสตาร์ทอัพสำหรับวัยรุ่นในไทย\n- มีพื้นที่เรียนรู้ ห้องเวิร์กชอป และกิจกรรมแข่งทำโปรเจกต์อย่าง HamNest',
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          title: 'คืนเดโมร้างแห่ง Hamster Hub',
          subtitle: 'Midnight Demo Night at Hamster Hub',
          theme: 'mystery',
          goal: 'กู้ไฟล์เดโมก่อนเส้นตาย 01:15 น. และหาตัวคนปิดไฟห้องเวิร์กชอป',
          deadline: '15 นาที',
          containment: 'ประตูคีย์การ์ดของฮับล็อกระบบอัตโนมัติหลังเที่ยงคืน',
          specialRules: ['ห้ามปิดเซิร์ฟเวอร์เดโมกลางคัน'],
          keyClues: ['ประวัติเข้าห้องเวิร์กชอป', 'โพสต์อิทบอร์ด Pitch', 'ไฟล์เสียงในเครื่องอัด'],
          setting: 'พื้นที่เรียนรู้ Hamster Hub ยามดึกก่อนวันส่งโปรเจกต์',
          premise: 'คุณและทีมอยู่ปั่นโปรเจกต์คืนสุดท้าย แต่ระบบคีย์การ์ดล็อกเอง',
          openingSummary: 'ไฟห้องเวิร์กชอปดับลงพร้อมเสียงโปรเจกเตอร์เปิดเอง',
          ambience: 'room',
          truthSheet: 'ความจริง 1. มีคนแอบเข้ามาสลับแฟลชไดรฟ์เดโม 2. บันทึกคีย์การ์ดระบุเวลาชัดเจน',
        }),
      });

    const result = await generateCustomEpisode('ในคืนที่น่ากลัวของ Hamster Hub');
    expect(result.mode).toBe('gemini');
    expect(result.blueprint.title).toBe('คืนเดโมร้างแห่ง Hamster Hub');
    expect(generateContentMock).toHaveBeenCalledTimes(2);

    const searchCall = generateContentMock.mock.calls[0][0];
    expect(searchCall.config.tools).toEqual([{ googleSearch: {} }]);

    const blueprintCall = generateContentMock.mock.calls[1][0];
    expect(blueprintCall.config.systemInstruction).toContain('ข้อมูลโลกจริงจากการค้นหา');
    expect(blueprintCall.config.systemInstruction).toContain('HamNest');
  });

  it('does not re-run the entire failover chain on timeout/429/503 errors', async () => {
    process.env.GEMINI_API_KEY = 'mock-gemini-key';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // 3 models in default order -> each called once, NOT 2x (6 calls)
    generateContentMock.mockRejectedValue(
      new Error('Gemini Episode Generator timed out after 22000ms')
    );

    try {
      const result = await generateCustomEpisode({
        prompt: 'ลิฟต์ค้าง',
      });
      expect(result.mode).toBe('demo');
      expect(result.fallbackReason).toContain('timed out');
      expect(generateContentMock).toHaveBeenCalledTimes(3);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('deduplicates specialRules, distributes 2-3 spotted quest items across non-start nodes, and strips Mint/Knight leaks in activeThreads', async () => {
    const sanitized = sanitizeGeneratedBlueprint(
      JSON.stringify({
        title: 'ปาร์ตี้หมูกระทะทะลุมิติ',
        subtitle: 'BBQ Party',
        theme: 'chaos-meme',
        goal: 'รวบรวมวัตถุดิบลับครบ 3 อย่างก่อนเตาดับ',
        deadline: '15 นาที',
        containment: 'ประตูร้านหมูกระทะล็อกจนกว่าจะปิ้งหมูชิ้นสุดท้ายเสร็จ',
        specialRules: [
          'ห้ามแย่งเบคอนคนอื่น',
          '  ห้ามแย่งเบคอนคนอื่น  ',
          'ต้องใส่: ห้ามแอบเทน้ำจิ้ม',
          'ห้ามแอบเทน้ำจิ้ม',
          'ต้องร้องเพลงทุกครั้งที่พลิกหมู',
        ],
        keyClues: [
          'ซอสสูตรลับถูกซ่อนหลังเคาน์เตอร์',
          'ตะเกียบทองคำอยู่ในโซนของหวาน',
          'ถ่านวิเศษอยู่หลังครัว',
        ],
        setting: 'ร้านหมูกระทะกลางคืนที่มีหมอกควันลอยฟุ้ง',
        premise: 'ปาร์ตี้หมูกระทะกลายเป็นภารกิจกอบกู้วัตถุดิบลับ',
        openingSummary: '01:00 เตาหมูกระทะเริ่มส่งแสงประหลาด',
        ambience: 'room',
        truthSheet: 'ความจริง 1. พ่อครัวซ่อนซอสสูตรลับไว้ 2. เพื่อนร่วมโต๊ะแอบสลับจาน',
        initialWorldState: {
          location: 'bbq_table',
          locationLabel: 'โต๊ะหมูกระทะ',
          tapeState: 'stopped',
          doorState: 'locked',
          lightsOn: true,
          mintStatus: 'กำลังคีบหมู',
          knightStatus: 'รออยู่หน้าร้าน',
          inventory: ['ตะเกียบ'],
          activeThreads: [
            'เป้าหมาย: รวบรวมวัตถุดิบลับครบ 3 อย่าง',
            'Mint กำลังแอบซ่อนน้ำจิ้มจาก Knight และ มิ้นต์ ไม่ยอมบอก ไนท์',
          ],
          minutesLeft: 15,
          sceneMap: {
            currentNodeId: 'bbq_table',
            nodes: [
              { id: 'bbq_table', label: 'โต๊ะหมูกระทะ', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
              { id: 'dessert_bar', label: 'โซนของหวาน', kind: 'room', status: 'discovered', gridX: 1, gridY: 0 },
              { id: 'kitchen_back', label: 'หลังครัว', kind: 'landmark', status: 'hinted', gridX: 2, gridY: 0 },
              { id: 'cashier_desk', label: 'เคาน์เตอร์', kind: 'landmark', status: 'hinted', gridX: 0, gridY: 1 },
            ],
            edges: [
              { from: 'bbq_table', to: 'dessert_bar' },
              { from: 'dessert_bar', to: 'kitchen_back' },
              { from: 'bbq_table', to: 'cashier_desk' },
            ],
            items: [],
          },
        },
        cast: {
          narrator: { id: 'narrator', name: 'ไพม่อน', gender: 'female', role: 'Narrator', voiceName: 'Aoede', voiceDescription: 'ใส' },
          mint: { id: 'mint', name: 'ข้าวปั้น', gender: 'female', role: 'เพื่อนสายกิน', voiceName: 'Aoede', voiceDescription: 'สนุก' },
          knight: { id: 'knight', name: 'พี่เอก', gender: 'male', role: 'เจ้าของร้าน', voiceName: 'Fenrir', voiceDescription: 'เฮฮา' },
          tape: { id: 'tape', name: 'ลำโพงร้าน', gender: 'female', role: 'ลำโพง', voiceName: 'Kore', voiceDescription: 'ก้อง' },
        },
      }),
      {
        prompt: 'ปาร์ตี้หมูกระทะทะลุมิติ',
        theme: 'chaos-meme',
        specialRule: 'ห้ามแอบเทน้ำจิ้ม',
        mintName: 'ข้าวปั้น',
        knightName: 'พี่เอก',
      }
    ) as {
      specialRules: string[];
      initialWorldState: {
        activeThreads: string[];
        sceneMap?: {
          currentNodeId: string;
          items: Array<{ id: string; name: string; nodeId: string; status: string }>;
        };
      };
    };

    // Deduped specialRules (case-insensitive + substring containment for custom specialRule)
    expect(sanitized.specialRules).toEqual([
      'ห้ามแย่งเบคอนคนอื่น',
      'ต้องใส่: ห้ามแอบเทน้ำจิ้ม',
      'ต้องร้องเพลงทุกครั้งที่พลิกหมู',
    ]);

    // Synthesized 3 distinct 'spotted' quest items on distinct non-start nodes
    const map = sanitized.initialWorldState.sceneMap!;
    const spottedNonStart = map.items.filter(
      (it) => it.status === 'spotted' && it.nodeId !== map.currentNodeId
    );
    expect(spottedNonStart.length).toBeGreaterThanOrEqual(2);
    expect(spottedNonStart.length).toBeLessThanOrEqual(3);
    expect(new Set(spottedNonStart.map((it) => it.nodeId)).size).toBe(
      spottedNonStart.length
    );
    expect(new Set(spottedNonStart.map((it) => it.name)).size).toBe(
      spottedNonStart.length
    );

    // Horror template leaks (Mint / Knight / มิ้นต์ / ไนท์) stripped from activeThreads
    const threadsText = sanitized.initialWorldState.activeThreads.join(' ');
    expect(threadsText).not.toMatch(/\bMint\b|\bKnight\b|มิ้นต์|ไนท์/i);
    expect(threadsText).toContain('ข้าวปั้น');
    expect(threadsText).toContain('พี่เอก');
  });

  it('repairs companion narrator voice/register mismatch and cleans choice node IDs and deliveryNote tags', () => {
    const sanitized = sanitizeGeneratedBlueprint(
      JSON.stringify({
        title: 'ร้านแมวตีสอง',
        subtitle: 'ภารกิจกะเพรา',
        theme: 'chaos-meme',
        goal: 'ซื้อข้าวกะเพราให้ได้ก่อนร้านปิด',
        deadline: '10 นาที',
        containment: 'ร้านสะดวกซื้อปิดประตูมิติชั่วคราว',
        specialRules: ['ห้ามเหยียบหางแมว'],
        keyClues: ['ปลาทู', 'ซอสกะเพรา', 'ไข่ดาว'],
        setting: 'ร้านสะดวกซื้อที่มีแต่พนักงานแมวตอนตีสอง',
        premise: 'คุณต้องซื้อข้าวกะเพราจากแมวให้ได้',
        openingSummary: 'เปิดฉากในร้านสะดวกซื้อแมว',
        ambience: 'silent',
        companionMode: {
          enabled: true,
          name: 'ไพม่อน',
          personality: 'ขี้เล่น กวนๆ',
          speechStyle: 'พูดกันเอง',
        },
        truthSheet: 'ความจริง 1. ผู้จัดการแมวหิวปลาทู 2. กะเพราซ่อนอยู่หลังตู้แช่',
        cast: {
          narrator: {
            id: 'narrator',
            name: 'ไพม่อน',
            gender: 'male',
            role: 'คู่หูนำทาง',
            voiceName: 'Charon',
            voiceDescription: 'ทุ้มต่ำ',
            register: 'narrator',
            dspProfile: 'room_human',
          },
          mint: {
            id: 'mint',
            name: 'มิน',
            gender: 'female',
            role: 'เพื่อน',
            voiceName: 'Aoede',
            voiceDescription: 'สดใส',
            register: 'peer',
            dspProfile: 'room_human',
          },
          knight: {
            id: 'knight',
            name: 'บอสแมวส้ม',
            gender: 'male',
            role: 'ผู้จัดการ',
            voiceName: 'Fenrir',
            voiceDescription: 'กวนๆ',
            register: 'peer',
            dspProfile: 'room_human',
          },
          tape: {
            id: 'tape',
            name: 'ลำโพงร้าน',
            gender: 'female',
            role: 'ประกาศ',
            voiceName: 'Kore',
            voiceDescription: 'ใสๆ',
            register: 'mysterious',
            dspProfile: 'room_human',
          },
        },
        openingSegments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            deliveryNote: 'ตื่นเต้น [panicked] [laughs]',
            text: 'โอייה ดูแมวนั่นดิ!',
            spokenText: '[excited] [tense] โอייה ดูแมวนั่นดิ! [panicked]',
            pauseMs: 400,
            sfx: 'none',
          },
          {
            speaker: 'mint',
            mood: 'calm',
            deliveryNote: 'ขำๆ',
            text: 'รีบไปซื้อกะเพราเหอะ',
            spokenText: '[giggles] รีบไปซื้อกะเพราเหอะ',
            pauseMs: 400,
            sfx: 'none',
          },
        ],
        openingChoices: [
          { id: 'c1', label: 'วิ่งไปตู้แช่แข็ง (node_3)' },
          { id: 'c2', label: 'ทักทายบอสแมวส้ม' },
        ],
      }),
      {
        prompt: 'ร้านสะดวกซื้อแมวตีสอง',
        theme: 'chaos-meme',
        enableCompanion: true,
        companionName: 'ไพม่อน',
      }
    ) as {
      cast: {
        narrator: { gender: string; voiceName: string; register: string };
      };
      openingSegments: Array<{ deliveryNote: string; text: string; spokenText: string }>;
      openingChoices: Array<{ label: string }>;
    };

    expect(sanitized.cast.narrator.gender).toBe('female');
    expect(sanitized.cast.narrator.voiceName).toBe('Aoede');
    expect(sanitized.cast.narrator.register).toBe('peer');
    expect(sanitized.openingSegments[0].deliveryNote).toBe('ตื่นเต้น');
    expect(sanitized.openingSegments[0].text).toBe('โอ ดูแมวนั่นดิ!');
    expect(sanitized.openingSegments[0].spokenText).toBe('[excited] โอ ดูแมวนั่นดิ! [nervous]');
    expect(sanitized.openingChoices[0].label).toBe('วิ่งไปตู้แช่แข็ง');
  });
});
