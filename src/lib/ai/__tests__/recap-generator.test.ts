import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDemoStoryRecap,
  formatRecapShareText,
  generateStoryRecap,
  StoryRecapSchema,
} from '@/lib/ai/recap-generator';
import { resolveEndingTier } from '@/components/CaseTapeSummary';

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

describe('story recap generator', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('produces a valid deterministic zero-key demo recap with minimal input', async () => {
    const recap = await generateStoryRecap({
      storyTitle: 'ห้องชมรม 404',
      clockTime: '00:00',
      endingId: 'ending_release',
      endingTitle: 'ปลดปล่อย (True Ending)',
      endingSummary: 'คุณเปิดโปงความจริงของเทปม้วนนั้นก่อนเที่ยงคืนได้สำเร็จ',
      cluesCount: 4,
      peakTension: 88,
    });

    expect(StoryRecapSchema.safeParse(recap).success).toBe(true);
    expect(recap.mode).toBe('demo');
    expect(recap.headline).toContain('ห้องชมรม 404');
    expect(recap.highlights.length).toBeGreaterThanOrEqual(1);
    expect(recap.shareText).toContain('#iVoice');
    expect(recap.mvpTag).toContain('นักสืบตาไว');
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('builds rich Co-op demo recap from actionTimeline, revealedRoles, and voteVerdict', () => {
    const recap = buildDemoStoryRecap({
      storyTitle: 'คืนหลอนสวนยาง',
      clockTime: '03:15',
      endingId: 'trapped_until_dawn',
      endingTitle: 'ติดแหง็กจนสาง (Neutral Ending)',
      endingSummary: 'ทุกคนทนรอจนฟ้าสางได้ แต่ไม่มีใครลืมเสียงจากชั้นสอง',
      cluesCount: 3,
      peakTension: 92,
      players: [
        { name: 'มินท์', isHost: true },
        { name: 'ปอนด์' },
        { name: 'บอส' },
      ],
      revealedRoles: [
        { name: 'มินท์', roleId: 'survivor', roleTitle: 'ผู้เอาตัวรอด' },
        { name: 'ปอนด์', roleId: 'saboteur', roleTitle: 'หนอนบ่อนไส้' },
        { name: 'บอส', roleId: 'survivor', roleTitle: 'ผู้เอาตัวรอด' },
      ],
      voteVerdict: {
        caughtSaboteur: true,
        summary: 'กลุ่มโหวตจับปอนด์ได้ทันก่อนเข้าห้องนอน',
      },
      actionTimeline: [
        {
          turnVersion: 1,
          clockTime: '02:30',
          actions: [{ playerName: 'มินท์', text: 'ส่องไฟฉายไปที่ท่าน้ำ' }],
        },
        {
          turnVersion: 2,
          clockTime: '02:50',
          actions: [{ playerName: 'ปอนด์', text: 'แอบปิดตะเกียงเจ้าพายุ' }],
        },
      ],
      locationLabels: ['เรือหางยาวในคลอง', 'ท่าน้ำสวนยาง', 'บ้านไม้สองชั้น'],
    });

    expect(recap.mode).toBe('demo');
    expect(recap.mvpTag).toContain('มินท์');
    expect(recap.highlights.some((h) => h.actor === 'มินท์')).toBe(true);
    expect(recap.narrativeRecap).toContain('ปอนด์');
    expect(recap.shareText).toContain('คืนหลอนสวนยาง');
  });

  it('extracts highlights from solo history and locationLabels when actionTimeline is absent', () => {
    const recap = buildDemoStoryRecap({
      storyTitle: 'ทางด่วนตีสอง',
      history: [
        { role: 'user', summary: 'หมุนคลื่นวิทยุหาสัญญาณฉุกเฉิน' },
        { role: 'director', summary: 'เสียงปลายสายเรียกชื่อคุณทั้งที่รถล็อกอยู่' },
        { role: 'user', summary: 'เหยียบคันเร่งฝ่าด่านทางออก' },
      ],
      locationLabels: ['กิโลเมตรที่ 38', 'จุดพักรถร้าง'],
    });

    expect(recap.highlights.length).toBeGreaterThanOrEqual(2);
    expect(recap.highlights[0].moment).toContain('หมุนคลื่นวิทยุ');
  });

  it('uses Gemini when API key is configured, strips markdown fences, and fills shareText if omitted', async () => {
    process.env.GEMINI_API_KEY = 'test-recap-key';
    generateContentMock.mockResolvedValueOnce({
      text:
        '```json\n' +
        JSON.stringify({
          headline: 'คืนเดือดสวนยาง: แผ่นยันต์สุดท้ายก่อนฟ้าสาง',
          logline: 'สามเพื่อนซี้กับไพม่อนฝ่าความมืดปราบผีแม่ม่ายแบบเฉียดตาย',
          narrativeRecap:
            'เริ่มจากเรือหางยาวกลางคลองมืดสนิท ทีมลุยเก็บตะเกียงและแผ่นยันต์จนขึ้นไปเผชิญหน้าชั้นสองและปิดฉากได้ทันก่อนตีสี่',
          highlights: [
            { actor: 'มินท์', moment: 'จุดตะเกียงเจ้าพายุกลางโรงเก็บน้ำยาง' },
            { actor: 'ปอนด์', moment: 'คว้าแผ่นยันต์ทันก่อนประตูชั้นสองปิด' },
          ],
          mvpTag: 'มินท์ · มือปราบสวนยาง',
        }) +
        '\n```',
    });

    const recap = await generateStoryRecap({
      storyTitle: 'คืนหลอนสวนยาง',
      endingTitle: 'ปราบผีแม่ม่ายสำเร็จ (True Ending)',
      clockTime: '03:45',
      cluesCount: 4,
      peakTension: 90,
    });

    expect(recap.mode).toBe('gemini');
    expect(recap.headline).toContain('คืนเดือดสวนยาง');
    expect(recap.shareText).toContain('คืนเดือดสวนยาง');
    expect(recap.shareText).toContain('#iVoice');
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to deterministic demo recap when Gemini errors', async () => {
    process.env.GEMINI_API_KEY = 'test-recap-key';
    generateContentMock.mockRejectedValue(
      Object.assign(new Error('bad request'), { status: 400 })
    );

    const recap = await generateStoryRecap({
      storyTitle: 'อพาร์ตเมนต์ 904',
      endingTitle: 'ขังตัวเองจนรุ่งสาง (Survival Ending)',
    });

    expect(recap.mode).toBe('demo');
    expect(recap.headline).toContain('อพาร์ตเมนต์ 904');
  });

  it('formatRecapShareText stays compact and includes stats when provided', () => {
    const text = formatRecapShareText(
      {
        headline: 'คืนหลอน 404',
        logline: 'จบแบบหักมุมสุดขีด',
        highlights: [{ actor: 'ต้น', moment: 'เปิดเทปย้อนหลัง' }],
        mvpTag: 'ต้น · มือไวใจถึง',
      },
      {
        storyTitle: 'ห้องชมรม 404',
        clockTime: '23:59',
        cluesCount: 3,
        peakTension: 80,
      }
    );

    expect(text).toContain('🎬 คืนหลอน 404');
    expect(text).toContain('• [ต้น] เปิดเทปย้อนหลัง');
    expect(text).toContain('23:59 น.');
    expect(text).toContain('#iVoice');
  });
});

describe('CaseTapeSummary resolveEndingTier Neutral Ending classification', () => {
  it('classifies neutral, trapped_until_dawn, and รอดถึงเช้า as Neutral Ending instead of Bad/Survival Ending', () => {
    expect(resolveEndingTier('trapped_until_dawn', 'ติดแหง็กจนสาง (Neutral Ending)').label).toBe(
      'Neutral Ending'
    );
    expect(resolveEndingTier('ending_neutral', 'จบกลางๆ').label).toBe('Neutral Ending');
    expect(resolveEndingTier('ending_dawn', 'รอดถึงเช้าแบบหวุดหวิด').label).toBe('Neutral Ending');
    expect(resolveEndingTier('ending_balcony_fall', 'ระเบียงชั้นเก้า (Bad Ending)').label).toBe(
      'Bad Ending'
    );
  });
});
