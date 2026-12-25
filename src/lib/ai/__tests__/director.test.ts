import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyPostLlmStateGuard,
  applyPlayerHpDeltas,
  applyWorldStateUpdate,
  buildDirectorSystemPrompt,
  buildFallbackClimaxCrisis,
  buildForcedTimeoutSegment,
  buildPacingDirective,
  buildSafeEndingSummary,
  clampPlayerHpDelta,
  computeBeatFromMinutesLeft,
  computeEnforcedTensionDelta,
  extractFirstSegmentFromPartialJson,
  generateNextTurn,
  generateZoneTurn,
  sanitizeDirectorRawOutput,
  selectDirectorModelTier,
  sanitizeNaturalThaiText,
  sanitizeSpokenActingTags,
  shuffleAndStripChoiceTiers,
} from '@/lib/ai/director';
import { generateShowrunnerNote } from '@/lib/ai/showrunner';
import { resolveEndingSfx } from '@/components/stage/useVoicePlayback';
import { APARTMENT_904_BLUEPRINT } from '@/stories/apartment-904';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import { HIGHWAY_2AM_BLUEPRINT } from '@/stories/highway-2am';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import { createGameState } from '@/stories/state';
import type { SceneMapState, StoryBlueprint } from '@/stories/types';

const generateContentMock = vi.fn();
const generateContentStreamMock = vi.fn();

vi.mock('@google/genai', () => {
  return {
    ThinkingLevel: { MINIMAL: 'MINIMAL', LOW: 'LOW' },
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: generateContentMock,
        generateContentStream: generateContentStreamMock,
      };
    },
  };
});

describe('AI Director pure helpers and guardrails', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = 'test-mock-key';
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('injects current beat and next beat target from blueprint.beats into system prompt', () => {
    const prompt = buildDirectorSystemPrompt(CLUBROOM_404_BLUEPRINT, undefined, 2);
    expect(prompt).toContain('เสียงฝีเท้าและพิรุธ');
    expect(prompt).toContain('23:50');
    expect(prompt).toContain('ไฟดับและสายปริศนา');
    expect(prompt).toContain('23:55');
  });

  it('derives character speech register pronouns per cast member instead of forcing peer pronouns on พี่ชัย or รปภ.เอก', () => {
    const highwayPrompt = buildDirectorSystemPrompt(HIGHWAY_2AM_BLUEPRINT);
    expect(highwayPrompt).toContain('พี่ชัย');
    expect(highwayPrompt).toMatch(/senior_polite|รุ่นพี่|ผู้ใหญ่/);
    expect(highwayPrompt).not.toMatch(/เพื่อนรุ่นเดียวกัน.*พี่ชัย/);

    const aptPrompt = buildDirectorSystemPrompt(APARTMENT_904_BLUEPRINT);
    expect(aptPrompt).toContain('รปภ.เอก');
    expect(aptPrompt).toMatch(/formal_guard|เจ้าหน้าที่|สุภาพ/);
    expect(aptPrompt).not.toMatch(/เพื่อนรุ่นเดียวกัน.*รปภ\.เอก/);
  });

  it('pins activeThreads[0] (the episode goal) when slicing activeThreads to max 8 and supports removeInventory/resolveThreads', () => {
    const initial = createGameState(CLUBROOM_404_BLUEPRINT).worldState;
    const goal = initial.activeThreads[0];
    const next = applyWorldStateUpdate(
      initial,
      {
        addInventory: ['ป้ายชื่อพี่พราว'],
        removeInventory: ['ไฟฉายพวงกุญแจ'],
        resolveThreads: ['ประตูทางออกล็อกจากด้านในเอง'],
        addThreads: [
          'thread-1',
          'thread-2',
          'thread-3',
          'thread-4',
          'thread-5',
          'thread-6',
          'thread-7',
          'thread-8',
          'thread-9',
        ],
        minutesSpent: 2,
      },
      15
    );

    expect(next.activeThreads.length).toBeLessThanOrEqual(8);
    expect(next.activeThreads[0]).toBe(goal);
    expect(next.activeThreads).not.toContain('ประตูทางออกล็อกจากด้านในเอง');
    expect(next.inventory).toContain('ป้ายชื่อพี่พราว');
    expect(next.inventory).not.toContain('ไฟฉายพวงกุญแจ');
  });

  it('strips markdown fences, clamps out-of-range numeric fields, drops empty secretWhisper, and validates endingId', () => {
    const rawWithFences = '```json\n' + JSON.stringify({
      worldStateUpdate: {
        minutesSpent: 9,
        tensionDelta: 99,
        trustDelta: { mint: -99, knight: 80 },
      },
      segments: [
        {
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'กระซิบเร็ว',
          text: 'เดี๋ยวก่อนนะ',
          spokenText: '[nervous] เดี๋ยวก่อนนะ',
          pauseMs: 5000,
          sfx: 'intercom_buzz',
        },
      ],
      choices: [{ id: 'c1', label: 'ถามต่อ' }],
      secretWhisper: { targetPlayerName: '', text: '' },
      ended: true,
      endingId: 'non_existent_ending_id',
    }) + '\n```';

    const sanitized = sanitizeDirectorRawOutput(rawWithFences, APARTMENT_904_BLUEPRINT) as {
      worldStateUpdate: {
        minutesSpent: number;
        tensionDelta: number;
        trustDelta: { mint: number; knight: number };
      };
      segments: Array<{ pauseMs: number }>;
      secretWhisper?: unknown;
      endingId?: string;
    };

    expect(sanitized.worldStateUpdate.minutesSpent).toBe(3);
    expect(sanitized.worldStateUpdate.tensionDelta).toBe(35);
    expect(sanitized.worldStateUpdate.trustDelta.mint).toBe(-30);
    expect(sanitized.worldStateUpdate.trustDelta.knight).toBe(30);
    expect(sanitized.segments[0].pauseMs).toBe(2000);
    expect(sanitized.secretWhisper).toBeUndefined();
    expect(
      APARTMENT_904_BLUEPRINT.endings.some((e) => e.id === sanitized.endingId)
    ).toBe(true);
  });

  it('blocks premature True/Dark/Secret endings before Turn 4 and replaces victory epilogue with an in-scene interruption', async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: {
          minutesSpent: 2,
          tensionDelta: -20,
          addClues: ['รองเท้าเปียก'],
        },
        segments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            deliveryNote: 'สรุปชัยชนะ',
            text: 'ตำรวจจับเมย์ได้แล้ว คุณรอดปลอดภัยอย่างสมบูรณ์ในที่สุด',
            spokenText: 'ตำรวจจับเมย์ได้แล้ว คุณรอดปลอดภัยอย่างสมบูรณ์ในที่สุด',
            pauseMs: 500,
            sfx: 'ending_sting_relief',
          },
        ],
        choices: [],
        ended: true,
        endingId: 'ending_exposed_truth',
        endingTitle: 'หน้ากากที่หลุดออก (True Ending)',
        endingSummary: 'ชนะแล้ว',
      }),
    });

    const state = {
      ...createGameState(APARTMENT_904_BLUEPRINT),
      turnCount: 2,
      cluesFound: ['clue-1', 'clue-2'],
    };

    const res = await generateNextTurn(APARTMENT_904_BLUEPRINT, state, 'เปิดโปงเมย์แล้วจบเกมเลย');
    expect(res.mode).toBe('gemini');
    expect(res.ended).toBe(false);
    expect(res.endingId).toBeUndefined();
    expect(res.choices.length).toBeGreaterThan(0);
    const fullText = res.segments.map((s) => s.text).join(' ');
    expect(fullText).not.toContain('ตำรวจจับเมย์ได้แล้ว');
    expect(fullText).not.toMatch(/ผี|วิญญาณ/);
  });

  it('preserves radio_static and intercom_buzz in condo/room episodes and enforces crisis/whisper caps', async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 10 },
        segments: [
          {
            speaker: 'knight',
            mood: 'tense',
            deliveryNote: 'ผ่านอินเตอร์คอม',
            text: 'คุณยังอยู่ไหมครับ',
            spokenText: 'คุณยังอยู่ไหมครับ',
            pauseMs: 400,
            sfx: 'intercom_buzz',
          },
          {
            speaker: 'tape',
            mood: 'eerie',
            deliveryNote: 'เสียงบันทึก',
            text: 'อย่าดื่มชานะ',
            spokenText: '[whispers] อย่าดื่มชานะ',
            pauseMs: 450,
            sfx: 'radio_static',
          },
        ],
        choices: [{ id: 'c1', label: 'ตอบเอก' }],
        crisis: {
          seconds: 12,
          prompt: 'เมย์กำลังเดินมา',
          timeoutAction: 'เมย์คว้าแก้วชา',
        },
        secretWhisper: {
          targetPlayerName: 'UnknownGhostPlayer',
          text: 'เมย์กำลังมองคุณอยู่',
        },
        ended: false,
      }),
    });

    const state = {
      ...createGameState(APARTMENT_904_BLUEPRINT),
      turnCount: 3,
      crisisCount: 2,
      whisperCount: 1,
    };

    const res = await generateNextTurn(
      APARTMENT_904_BLUEPRINT,
      state,
      'ฟังอินเตอร์คอม',
      undefined,
      ['ปอนด์', 'บีม']
    );

    expect(res.segments[0].sfx).toBe('intercom_buzz');
    expect(res.segments[1].sfx).toBe('radio_static');
    // crisisCount is already 2 -> must suppress crisis
    expect(res.crisis).toBeUndefined();
    // secretWhisper targetPlayerName not in playerNames -> must suppress
    expect(res.secretWhisper).toBeUndefined();
  });

  it('computes beats accurately from minutesLeft', () => {
    expect(computeBeatFromMinutesLeft(CLUBROOM_404_BLUEPRINT, 15)).toBe(1);
    expect(computeBeatFromMinutesLeft(CLUBROOM_404_BLUEPRINT, 10)).toBe(2);
    expect(computeBeatFromMinutesLeft(CLUBROOM_404_BLUEPRINT, 5)).toBe(3);
    expect(computeBeatFromMinutesLeft(CLUBROOM_404_BLUEPRINT, 2)).toBe(4);
    expect(computeBeatFromMinutesLeft(CLUBROOM_404_BLUEPRINT, 0)).toBe(5);
  });

  it('never leaks author conditionSummary in buildSafeEndingSummary and appends closing segment on forced timeout', async () => {
    const ending = CLUBROOM_404_BLUEPRINT.endings[0];
    const safeFromAuthorSpec = buildSafeEndingSummary(
      CLUBROOM_404_BLUEPRINT,
      ending,
      'ผู้เล่นเก็บเบาะแสครบ 2 ชิ้นแล้วขอโทษพี่พราว'
    );
    expect(safeFromAuthorSpec).not.toMatch(/^ผู้เล่น/);
    expect(safeFromAuthorSpec).toContain(CLUBROOM_404_BLUEPRINT.title);

    const safeFromNarrative = buildSafeEndingSummary(
      CLUBROOM_404_BLUEPRINT,
      ending,
      'เสียงเทปหยุดหมุนลงพร้อมแสงแรกที่ส่องลอดเข้ามาในห้องชมรม'
    );
    expect(safeFromNarrative).toBe(
      'เสียงเทปหยุดหมุนลงพร้อมแสงแรกที่ส่องลอดเข้ามาในห้องชมรม'
    );

    const timeoutSeg = buildForcedTimeoutSegment(
      CLUBROOM_404_BLUEPRINT,
      '00:00',
      ending.title
    );
    expect(timeoutSeg.text).toContain('00:00');
    expect(timeoutSeg.sfx).toBe('ending_sting_dark');

    // Simulate Gemini returning ended: false even when minutesLeft hits 0
    process.env.GEMINI_API_KEY = 'test-key-timeout';
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 3, tensionDelta: 10 },
        segments: [
          {
            speaker: 'mint',
            mood: 'panic',
            deliveryNote: 'ตื่นตระหนก',
            text: 'เราจะเปิดประตูเลยไหม?!',
            spokenText: '[nervous] เราจะเปิดประตูเลยไหม?!',
            pauseMs: 400,
            sfx: 'none',
          },
        ],
        choices: [{ id: 'c1', label: 'เปิดประตู' }],
        ended: false,
      }),
    });

    const base = createGameState(CLUBROOM_404_BLUEPRINT);
    const finalTurnState = {
      ...base,
      turnCount: 5,
      worldState: { ...base.worldState, minutesLeft: 2 },
    };

    const res = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      finalTurnState,
      'ลองเปิดประตู'
    );
    expect(res.ended).toBe(true);
    expect(res.choices).toEqual([]);
    expect(res.segments.length).toBeGreaterThanOrEqual(2);
    expect(res.segments[res.segments.length - 1].sfx).toBe('ending_sting_dark');
    expect(res.endingSummary).not.toMatch(/^ผู้เล่น/);
  });

  it('enforces Act pacing directives, Beat 3/4 tension floor, climax crisis safety net, and clean ending sting', async () => {
    const base = createGameState(CLUBROOM_404_BLUEPRINT);
    expect(buildPacingDirective(CLUBROOM_404_BLUEPRINT, base, 1)).toContain('ACT 1');
    expect(buildPacingDirective(CLUBROOM_404_BLUEPRINT, base, 3)).toContain('MIDPOINT TWIST');
    expect(buildPacingDirective(CLUBROOM_404_BLUEPRINT, base, 4)).toContain('CLIMAX SQUEEZE');

    // Beat 3 floor = 55; Beat 4 floor = 72
    expect(computeEnforcedTensionDelta(30, 5, 3, false)).toBe(25);
    expect(computeEnforcedTensionDelta(45, 5, 4, false)).toBe(27);
    expect(computeEnforcedTensionDelta(30, 5, 1, false)).toBe(5);
    expect(computeEnforcedTensionDelta(30, 5, 4, true)).toBe(5);

    const fallbackCrisis = buildFallbackClimaxCrisis(
      CLUBROOM_404_BLUEPRINT,
      base.worldState
    );
    expect(fallbackCrisis.seconds).toBe(12);
    expect(fallbackCrisis.prompt).toContain(CLUBROOM_404_BLUEPRINT.cast.mint.name);

    // Episode 4 clean_cut ending should play relief sting even at high tension
    expect(resolveEndingSfx('ending_clean_cut', 85)).toBe('ending_sting_relief');

    // End-to-end: Beat 4 turn where LLM omits crisis & returns low tensionDelta -> safety net kicks in
    process.env.GEMINI_API_KEY = 'test-key-pacing';
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 4 },
        segments: [
          {
            speaker: 'mint',
            mood: 'revelation',
            deliveryNote: 'กระซิบเสียงสั่น',
            text: 'เดี๋ยวก่อน... เสียงในเทปเมื่อกี้มันเสียงของฉันเอง!',
            spokenText: '[whispers] เดี๋ยวก่อน... เสียงในเทปเมื่อกี้มันเสียงของฉันเอง!',
            prePauseMs: 500,
            pauseMs: 600,
            sfx: 'heartbeat_spike',
          },
        ],
        choices: [
          { id: 'c1', label: 'จี้ถามมิ้นต์ตรงๆ' },
          { id: 'c2', label: 'ตรวจตลับเทปซ้ำ' },
          { id: 'c3', label: 'ถอยไปคุมประตู' },
        ],
        ended: false,
      }),
    });

    const climaxState = {
      ...base,
      turnCount: 4,
      tension: 50,
      crisisCount: 0,
      worldState: { ...base.worldState, minutesLeft: 4 },
    };

    const res = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      climaxState,
      'กดเล่นเทปต่อ'
    );
    expect(res.ended).toBe(false);
    expect(res.currentBeat).toBe(4);
    expect(res.tensionDelta).toBe(22); // lifted from 4 -> 22 so 50 + 22 = 72 floor
    expect(res.crisis).toBeDefined();
    expect(res.crisis?.seconds).toBe(12);
    expect(res.segments[0].prePauseMs).toBe(500);
  });

  it('supports Two-Frame diverged survival loop, dynamic custom_* endings, and literal action fidelity in prompt', async () => {
    const prompt = buildDirectorSystemPrompt(
      CLUBROOM_404_BLUEPRINT,
      undefined,
      2,
      undefined,
      null,
      'diverged',
      {
        situation: 'คุณทุบกระจกหนีออกมานอกระเบียงชั้น 4',
        threatStatus: 'เงาพี่พราวพุ่งตามมาทางหน้าต่างที่แตก',
        escapeProgress: 35,
        stakes: 'ต้องไต่ลงบันไดหนีไฟก่อนถูกคว้าตัว',
      }
    );
    expect(prompt).toContain('DIVERGED / OFF-SCRIPT SURVIVAL LOOP');
    expect(prompt).toContain('Literal Action Fidelity');
    expect(prompt).toContain('scenarioTier');
    expect(prompt).toContain('Inventory Sinks & Faucets');

    // Dynamic diverged ending ID is preserved instead of overwritten by pickTimeoutEnding
    const sanitized = sanitizeDirectorRawOutput(
      JSON.stringify({
        gmDecision: {
          literalAction: 'กระโดดคว้าท่อน้ำลงพื้นแล้ววิ่งพ้นรั้วโรงเรียน',
          actionCategory: 'breakout_escape',
          frame: 'diverged',
          routeReason: 'ผู้เล่นเอาตัวรอดครบจังหวะ',
          outcomeTone: 'success',
        },
        worldStateUpdate: {
          minutesSpent: 2,
          narrativeFrame: 'diverged',
          offScript: {
            situation: 'วิ่งพ้นรั้วโรงเรียนออกมาสู่ถนนใหญ่',
            threatStatus: 'เสียงกรีดร้องหยุดอยู่ที่หน้าต่างชั้น 4',
            escapeProgress: 100,
            stakes: 'รอดชีวิตออกมาได้หวุดหวิด',
          },
        },
        segments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            deliveryNote: 'หอบหายใจโล่งอก',
            text: 'คุณพุ่งพ้นรั้วเหล็กออกมาท่ามกลางสายฝน เสียงไล่ล่าด้านหลังเงียบหายไป',
            spokenText: 'คุณพุ่งพ้นรั้วเหล็กออกมาท่ามกลางสายฝน เสียงไล่ล่าด้านหลังเงียบหายไป',
            pauseMs: 500,
            sfx: 'ending_sting_relief',
          },
        ],
        choices: [],
        ended: true,
        endingId: 'custom_escape_good',
        endingTitle: 'ฝ่ากระจกหนีรอดกลางสายฝน',
        endingSummary: 'คุณทุบกระจกและฝ่าวงล้อมหนีออกมาจากตึกเรียนได้ทันเวลา',
        endingOutcome: 'good',
      }),
      CLUBROOM_404_BLUEPRINT
    ) as { endingId?: string };
    expect(sanitized.endingId).toBe('custom_escape_good');

    // End-to-end earned diverged escape on turn 3 is NOT blocked by prematureVictoryBlocked
    process.env.GEMINI_API_KEY = 'test-key-diverged';
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        gmDecision: {
          literalAction: 'ปาไฟฉายล่อแล้ววิ่งพ้นประตูรั้ว',
          actionCategory: 'breakout_escape',
          frame: 'diverged',
          routeReason: 'หนีสำเร็จครบ 100%',
          outcomeTone: 'success',
        },
        worldStateUpdate: {
          minutesSpent: 2,
          narrativeFrame: 'diverged',
          offScript: {
            situation: 'วิ่งพ้นเขตตึกเรียน',
            threatStatus: 'เสียงพี่พราวขาดหายไปด้านหลัง',
            escapeProgress: 100,
            stakes: 'รอดชีวิตสำเร็จ',
          },
        },
        segments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            deliveryNote: 'หอบแรงแต่โล่งใจ',
            text: 'คุณโยนไฟฉายล่อแล้วพุ่งผ่านประตูรั้วออกมาได้สำเร็จ',
            spokenText: 'คุณโยนไฟฉายล่อแล้วพุ่งผ่านประตูรั้วออกมาได้สำเร็จ',
            pauseMs: 500,
            sfx: 'ending_sting_relief',
          },
        ],
        choices: [],
        ended: true,
        endingId: 'custom_escape_good',
        endingTitle: 'ฝ่าวงล้อมหนีรอด',
        endingSummary: 'คุณสลัดเงาพี่พราวหลุดและหนีออกมาสู่ถนนใหญ่ได้ทันเวลา',
        endingOutcome: 'good',
      }),
    });

    const base = createGameState(CLUBROOM_404_BLUEPRINT);
    const divergedState = {
      ...base,
      turnCount: 3,
      worldState: {
        ...base.worldState,
        minutesLeft: 10,
        narrativeFrame: 'diverged' as const,
        offScript: {
          situation: 'วิ่งลงบันไดหนีไฟ',
          threatStatus: 'เสียงพี่พราวไล่จี้มา',
          escapeProgress: 70,
          stakes: 'เหลืออีกช่วงเดียวถึงประตูรั้ว',
        },
      },
    };
    const turnRes = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      divergedState,
      'โยนไฟฉายล่อแล้ววิ่งพ้นรั้ว'
    );
    expect(turnRes.ended).toBe(true);
    expect(turnRes.endingId).toBe('custom_escape_good');
    expect(turnRes.endingOutcome).toBe('good');
    expect(turnRes.worldState?.narrativeFrame).toBe('diverged');
  });

  it('shuffles choices and strips scenarioTier before returning to client', () => {
    const tiered = [
      { id: 'c1', label: 'ทางที่ดีที่สุด', scenarioTier: 'best' as const },
      { id: 'c2', label: 'ทางสายกลาง', scenarioTier: 'mid' as const },
      { id: 'c3', label: 'ทางเสี่ยงพัง', scenarioTier: 'worst' as const },
    ];
    const result = shuffleAndStripChoiceTiers(tiered, () => 0);
    expect(result).toHaveLength(3);
    expect(result.map((c) => c.id).sort()).toEqual(['c1', 'c2', 'c3']);
    for (const c of result) {
      expect('scenarioTier' in c).toBe(false);
    }
  });

  function createRubberPlantationFixture(): StoryBlueprint {
    const initialSceneMap: SceneMapState = {
      currentNodeId: 'canal_boat',
      nodes: [
        {
          id: 'canal_boat',
          label: 'เรือหางยาวกลางคลองสวนยาง',
          kind: 'outdoor',
          status: 'visited',
          gridX: 0,
          gridY: 0,
        },
        {
          id: 'riverbank',
          label: 'ท่าน้ำร้างริมคลอง',
          kind: 'outdoor',
          status: 'discovered',
          gridX: 0,
          gridY: -1,
        },
      ],
      edges: [{ from: 'canal_boat', to: 'riverbank' }],
      items: [],
    };

    return {
      ...CLUBROOM_404_BLUEPRINT,
      id: 'rubber-plantation',
      title: 'บ้านร้างสวนยาง (ผีแม่ม่าย)',
      subtitle: 'ผจญภัยคืนมืดกับไพม่อน',
      ambience: 'forest',
      locationImages: {
        canal_boat: '/images/rubber-house/canal-boat.jpg',
        riverbank: '/images/rubber-house/riverbank.jpg',
        house_front: '/images/rubber-house/house-front.jpg',
        floor1_shrine: '/images/rubber-house/floor1-shrine.jpg',
        floor2_widow: '/images/rubber-house/floor2-bedroom.jpg',
      },
      companionMode: {
        enabled: true,
        name: 'ไพม่อน',
        personality: 'ขี้เล่น ขี้กลัวแต่ปากดี ชอบลอยบินสอดส่องนำหน้าและคอยเตือนผู้เล่น',
        speechStyle: 'แทนตัวเองว่า "ไพม่อน" พูดไว สดใส ตกใจง่าย ชอบแทรกมุกแก้เครียดแต่ไม่ทิ้งจังหวะหลอน',
      },
      initialWorldState: {
        ...CLUBROOM_404_BLUEPRINT.initialWorldState,
        location: 'canal_boat',
        locationLabel: 'เรือหางยาวกลางคลองสวนยาง',
        inventory: ['ไฟฉายกันน้ำ'],
        sceneMap: initialSceneMap,
      },
    };
  }

  it('injects Paimon companion mode prompt block with eye-witness role, scout mechanic, and inventory-gated encounter rule', () => {
    const rubberBlueprint = createRubberPlantationFixture();
    const prompt = buildDirectorSystemPrompt(rubberBlueprint, undefined, 1);

    expect(prompt).toContain('ไพม่อน');
    expect(prompt).toMatch(/COMPANION MODE|คู่หู/);
    expect(prompt).toContain('scoutNodeId');
    expect(prompt).toContain('scoutNote');
    expect(prompt).toMatch(/Inventory-Gated|ไอเทมแก้ทาง|ของติดตัว/);
    expect(prompt).toContain(rubberBlueprint.companionMode!.personality);
    expect(prompt).toContain(rubberBlueprint.companionMode!.speechStyle);
    // Rule 1 must not contradict companion mode by capping narrator to 1 short segment
    expect(prompt).not.toContain('ใช้ `narrator` ได้ไม่เกิน 1 ท่อนสั้นๆ ต่อเทิร์น');

    // Backwards compatibility: episodes without companionMode must NOT get companion block
    const clubroomPrompt = buildDirectorSystemPrompt(CLUBROOM_404_BLUEPRINT, undefined, 1);
    expect(clubroomPrompt).not.toContain('COMPANION MODE');
    expect(clubroomPrompt).toContain('ใช้ `narrator` ได้ไม่เกิน 1 ท่อนสั้นๆ ต่อเทิร์น');
  });

  it('applies mapDelta from single Gemini call, updates worldState.sceneMap, syncs inventory, and passes spatial summary in userPrompt', async () => {
    const rubberBlueprint = createRubberPlantationFixture();
    const state = {
      ...createGameState(rubberBlueprint),
      turnCount: 2,
    };

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: {
          minutesSpent: 2,
          tensionDelta: 10,
        },
        mapDelta: {
          discoverNodes: [
            {
              id: 'house_front',
              label: 'ลานหน้าบ้านไม้ร้าง',
              kind: 'landmark',
              status: 'discovered',
              connectFromNodeId: 'riverbank',
            },
            {
              id: 'floor1_shrine',
              label: 'หิ้งพระชั้นหนึ่ง',
              kind: 'room',
              status: 'hinted',
              connectFromNodeId: 'house_front',
            },
          ],
          moveToNodeId: 'house_front',
          upsertItems: [
            {
              id: 'talisman',
              name: 'แผ่นยันต์',
              nodeId: 'house_front',
              status: 'carried',
              hint: 'แผ่นยันต์สีเหลืองเก่าๆ สำหรับกันผีแม่ม่าย',
            },
          ],
          scoutNodeId: 'floor1_shrine',
          scoutNote: 'ไพม่อนบินโฉบไปดูตรงหิ้งพระแล้ว เห็นธูปเพิ่งดับสดๆ ร้อนๆ เลย!',
          threatNodeId: 'floor1_shrine',
        },
        segments: [
          {
            speaker: 'narrator',
            mood: 'tense',
            deliveryNote: 'ตื่นเต้น กระซิบเร็วแบบไพม่อน',
            text: 'เฮ้ย! ไพม่อนเจอแผ่นยันต์ตกอยู่หน้าบ้าน เก็บไว้ก่อนเลยนะ!',
            spokenText: '[nervous] เฮ้ย! ไพม่อนเจอแผ่นยันต์ตกอยู่หน้าบ้าน เก็บไว้ก่อนเลยนะ!',
            pauseMs: 400,
            sfx: 'wood_creak',
          },
        ],
        choices: [
          { id: 'c1', label: 'เดินเข้าหิ้งพระชั้นหนึ่ง', scenarioTier: 'best' },
          { id: 'c2', label: 'ส่องไฟฉายรอบบ้าน', scenarioTier: 'mid' },
          { id: 'c3', label: 'ตะโกนเรียกคนในบ้าน', scenarioTier: 'worst' },
        ],
        ended: false,
      }),
    });

    const res = await generateNextTurn(
      rubberBlueprint,
      state,
      'ขึ้นฝั่งเดินไปหน้าบ้านร้างแล้วหยิบแผ่นยันต์'
    );

    expect(res.mode).toBe('gemini');
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArgs = generateContentMock.mock.calls[0][0] as { contents: string };
    expect(callArgs.contents).toContain('canal_boat');
    expect(callArgs.contents).toContain('riverbank');
    expect(callArgs.contents).toContain('mapDelta');
    expect(callArgs.contents).toContain('imageKey');
    expect(callArgs.contents).toContain('house_front');
    expect(callArgs.contents).toContain('floor1_shrine');
    expect(callArgs.contents).toContain('floor2_widow');

    expect(res.worldState?.sceneMap?.currentNodeId).toBe('house_front');
    expect(res.worldState?.sceneMap?.nodes.some((n) => n.id === 'house_front' && n.status === 'visited')).toBe(true);
    expect(res.worldState?.sceneMap?.nodes.some((n) => n.id === 'floor1_shrine')).toBe(true);
    expect(res.worldState?.sceneMap?.scoutNodeId).toBe('floor1_shrine');
    expect(res.worldState?.sceneMap?.threatNodeId).toBe('floor1_shrine');
    expect(res.worldState?.inventory).toContain('แผ่นยันต์');
    expect(res.worldState?.location).toBe('house_front');
    expect(res.worldState?.locationLabel).toBe('ลานหน้าบ้านไม้ร้าง');
  });

  it('progresses rubber-plantation demo fallback with Paimon narration, valid sceneMap transitions, and talisman inventory sync', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;

    const rubberBlueprint = createRubberPlantationFixture();
    let state = createGameState(rubberBlueprint);

    // Turn 1: canal_boat -> riverbank
    const t1 = await generateNextTurn(rubberBlueprint, state, 'พายเรือเข้าฝั่ง');
    expect(t1.mode).toBe('demo');
    expect(t1.segments.some((s) => s.speaker === 'narrator' && s.text.includes('ไพม่อน'))).toBe(true);
    expect(t1.worldState?.sceneMap?.currentNodeId).toBe('riverbank');

    // Turn 2: riverbank -> house_front
    state = { ...state, turnCount: 2, worldState: t1.worldState! };
    const t2 = await generateNextTurn(rubberBlueprint, state, 'เดินไปหน้าบ้าน');
    expect(t2.mode).toBe('demo');
    expect(t2.worldState?.sceneMap?.currentNodeId).toBe('house_front');
    expect(
      t2.worldState?.sceneMap?.nodes.find((n) => n.id === 'house_front')?.imageKey
    ).toBe('house_front');

    // Turn 3: house_front -> floor1_shrine + แผ่นยันต์
    state = { ...state, turnCount: 3, worldState: t2.worldState! };
    const t3 = await generateNextTurn(rubberBlueprint, state, 'เข้าไปดูหิ้งพระชั้นหนึ่ง');
    expect(t3.mode).toBe('demo');
    expect(t3.worldState?.sceneMap?.currentNodeId).toBe('floor1_shrine');
    expect(
      t3.worldState?.sceneMap?.nodes.find((n) => n.id === 'floor1_shrine')?.imageKey
    ).toBe('floor1_shrine');
    expect(t3.worldState?.inventory).toContain('แผ่นยันต์');

    // Turn 4: floor1_shrine -> floor2_hall
    state = { ...state, turnCount: 4, worldState: t3.worldState! };
    const hall = await generateNextTurn(rubberBlueprint, state, 'ขึ้นบันไดไป');
    expect(hall.worldState?.sceneMap?.currentNodeId).toBe('floor2_hall');
    expect(hall.ended).toBe(false);

    // Turn 5: floor2_hall -> floor2_widow
    state = { ...state, turnCount: 5, worldState: hall.worldState! };
    const t4 = await generateNextTurn(rubberBlueprint, state, 'ขึ้นไปชั้นสอง');
    expect(t4.mode).toBe('demo');
    expect(t4.worldState?.sceneMap?.currentNodeId).toBe('floor2_widow');
    expect(
      t4.worldState?.sceneMap?.nodes.find((n) => n.id === 'floor2_widow')?.imageKey
    ).toBe('floor2_widow');
    expect(t4.worldState?.sceneMap?.threatNodeId).toBe('floor2_widow');

    // Turn 6: both holy items banish the widow and the party leaves by boat
    state = {
      ...state,
      turnCount: 6,
      worldState: { ...t4.worldState!, inventory: [...t4.worldState!.inventory, 'ขันน้ำมนต์'] },
    };
    const end = await generateNextTurn(rubberBlueprint, state, 'ชูแผ่นยันต์');
    expect(end.ended).toBe(true);
    expect(end.worldState?.sceneMap?.currentNodeId).toBe('canal_return');

    // Running back to the boat from the hall ends with the survival ending
    state = { ...state, turnCount: 5, worldState: hall.worldState! };
    const fled = await generateNextTurn(rubberBlueprint, state, 'วิ่งลงบันไดกลับไปพลิกเรือแล้วพายหนี');
    expect(fled.ended).toBe(true);
    expect(fled.worldState?.sceneMap?.currentNodeId).toBe('canal_return');
  });

  it('banishes the widow even when the optional lantern was never picked up', async () => {
    const base = createGameState(RUBBER_PLANTATION_BLUEPRINT);
    const inventory = ['ไฟฉายกันน้ำ', 'แผ่นยันต์', 'ขันน้ำมนต์'];
    const play = async (carried: string[]) => {
      generateContentMock.mockResolvedValueOnce({
        text: JSON.stringify({
          worldStateUpdate: { minutesSpent: 1, tensionDelta: 5 },
          segments: [
            {
              speaker: 'narrator',
              mood: 'calm',
              deliveryNote: 'โล่งอก',
              text: 'ผีแม่ม่ายสงบลงแล้ว',
              spokenText: 'ผีแม่ม่ายสงบลงแล้ว',
              pauseMs: 300,
            },
          ],
          choices: [],
          ended: true,
          endingId: 'banish_widow_true',
          endingTitle: 'ปราบผีแม่ม่ายสำเร็จ',
          endingSummary: 'คุณสะกดผีแม่ม่ายได้สำเร็จ',
          endingOutcome: 'good',
        }),
      });
      return generateNextTurn(
        RUBBER_PLANTATION_BLUEPRINT,
        {
          ...base,
          turnCount: 7,
          worldState: {
            ...base.worldState!,
            minutesLeft: 6,
            inventory: carried,
            sceneMap: {
              currentNodeId: 'floor2_widow',
              nodes: ['latex_shed', 'floor2_hall', 'floor2_widow'].map((id, i) => ({
                id,
                label: id,
                kind: 'room' as const,
                status: 'visited' as const,
                gridX: 0,
                gridY: -i,
              })),
              edges: [],
              items: [
                {
                  id: 'item_lantern',
                  name: 'ตะเกียงเจ้าพายุ',
                  nodeId: 'latex_shed',
                  status: 'spotted' as const,
                },
              ],
            },
          },
        },
        'สาดน้ำมนต์แล้วแปะแผ่นยันต์ใส่ผีแม่ม่าย'
      );
    };

    const won = await play(inventory);
    expect(won.mode).toBe('gemini');
    expect(won.ended).toBe(true);
    expect(won.endingId).toBe('banish_widow_true');
    const { contents } = generateContentMock.mock.calls.at(-1)![0] as { contents: string };
    expect(contents).not.toContain('ไอเท็มภารกิจที่ยังขาดอยู่');

    // The episode's own rule still applies: both holy items are required
    const missingHolyWater = await play(['ไฟฉายกันน้ำ', 'แผ่นยันต์']);
    expect(missingHolyWater.ended).toBe(false);
  });

  it('fallback route: lantern from the shed, holy water from the back, then banish', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;

    const fixture = createRubberPlantationFixture();
    const blueprint = {
      ...fixture,
      initialWorldState: { ...fixture.initialWorldState, inventory: [] },
    };
    let state = createGameState(blueprint);
    const play = async (input: string) => {
      const turn = await generateNextTurn(blueprint, state, input);
      state = { ...state, turnCount: state.turnCount + 1, worldState: turn.worldState! };
      return turn;
    };

    await play('ขึ้นฝั่ง');
    const shed = await play('แวะโรงเก็บน้ำยางข้างทางก่อน');
    expect(shed.worldState?.sceneMap?.currentNodeId).toBe('latex_shed');
    expect(shed.worldState?.inventory.some((i) => i.includes('ตะเกียง'))).toBe(true);
    const back = await play('อ้อมไปดูหลังบ้าน');
    expect(back.worldState?.sceneMap?.currentNodeId).toBe('house_back');
    expect(back.worldState?.inventory).toContain('ขันน้ำมนต์');
    const shrine = await play('ปีนบันไดลิงขึ้นไป');
    expect(shrine.worldState?.inventory).toContain('แผ่นยันต์');
    await play('ขึ้นบันได');
    await play('เข้าห้องนอน');
    const end = await play('สาดน้ำมนต์แล้วแปะยันต์');
    expect(end.ended).toBe(true);
    expect(end.endingId).toBe(blueprint.endings[0].id);
    expect(end.worldState?.mistakes ?? 0).toBe(0);
  });

  it('shows the drifted flashlight on the riverbank only when the player left it', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;

    const fixture = createRubberPlantationFixture();
    const blueprint = {
      ...fixture,
      initialWorldState: { ...fixture.initialWorldState, inventory: [] },
    };
    const imageKeyAfter = async (input: string) => {
      const turn = await generateNextTurn(blueprint, createGameState(blueprint), input);
      return turn.worldState?.sceneMap?.nodes.find((n) => n.id === 'riverbank')?.imageKey;
    };

    expect(await imageKeyAfter('รีบขึ้นฝั่ง')).toBe('riverbank_flashlight');
    expect(await imageKeyAfter('คว้าไฟฉายแล้วขึ้นฝั่ง')).toBe('riverbank');
  });

  it('sanitizes malformed mapDelta subfields without dropping valid entries and preserves explicit null clears', () => {
    const raw = JSON.stringify({
      worldStateUpdate: { minutesSpent: 2 },
      mapDelta: {
        moveToNodeId: '',
        blockEdge: null,
        discoverNodes: [
          {
            id: 'house_front',
            label: 'ก'.repeat(140),
            kind: 'landmark',
            status: 'visited',
            connectFromNodeId: null,
            imageKey: '',
            description: 'ข'.repeat(350),
          },
          { id: '', label: 'bad node', kind: 'room' },
          { id: 'bad_kind', label: 'bad kind', kind: 'invalid_kind' },
        ],
        upsertItems: [
          {
            id: 'talisman',
            name: 'ค'.repeat(140),
            nodeId: '',
            status: 'spotted',
            hint: 'ง'.repeat(280),
          },
          { id: 'bad_item', name: 'broken', status: 'unknown_status' },
        ],
        threatNodeId: null,
        scoutNodeId: null,
        scoutNote: null,
      },
      segments: [
        {
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'ตื่นเต้น',
          text: 'ไพม่อนเจอทางเข้าหน้าบ้านแล้ว!',
          spokenText: 'ไพม่อนเจอทางเข้าหน้าบ้านแล้ว!',
          pauseMs: 400,
        },
      ],
      choices: [{ id: 'c1', label: 'เดินต่อ' }],
      ended: false,
    });

    const sanitized = sanitizeDirectorRawOutput(raw) as {
      mapDelta?: {
        moveToNodeId?: string;
        blockEdge?: unknown;
        discoverNodes?: Array<{
          id: string;
          label: string;
          status?: string;
          connectFromNodeId?: string;
          imageKey?: string;
          description?: string;
        }>;
        upsertItems?: Array<{
          id: string;
          name: string;
          nodeId?: string;
          hint?: string;
        }>;
        threatNodeId?: string | null;
        scoutNodeId?: string | null;
        scoutNote?: string | null;
      };
    };

    expect(sanitized.mapDelta).toBeDefined();
    expect(sanitized.mapDelta!.moveToNodeId).toBeUndefined();
    expect(sanitized.mapDelta!.blockEdge).toBeUndefined();
    expect(sanitized.mapDelta!.discoverNodes).toHaveLength(1);
    expect(sanitized.mapDelta!.discoverNodes![0].status).toBe('discovered');
    expect(sanitized.mapDelta!.discoverNodes![0].label).toHaveLength(120);
    expect(sanitized.mapDelta!.discoverNodes![0].description).toHaveLength(300);
    expect(sanitized.mapDelta!.discoverNodes![0].connectFromNodeId).toBeUndefined();
    expect(sanitized.mapDelta!.discoverNodes![0].imageKey).toBeUndefined();
    expect(sanitized.mapDelta!.upsertItems).toHaveLength(1);
    expect(sanitized.mapDelta!.upsertItems![0].name).toHaveLength(120);
    expect(sanitized.mapDelta!.upsertItems![0].hint).toHaveLength(240);
    expect(sanitized.mapDelta!.upsertItems![0].nodeId).toBeUndefined();
    expect(sanitized.mapDelta!.threatNodeId).toBeNull();
    expect(sanitized.mapDelta!.scoutNodeId).toBeNull();
    expect(sanitized.mapDelta!.scoutNote).toBeNull();
  });

  it('does not overwrite worldState.location when mapDelta.moveToNodeId is unknown and ignored by applyMapDelta', async () => {
    const rubberBlueprint = createRubberPlantationFixture();
    const state = {
      ...createGameState(rubberBlueprint),
      turnCount: 2,
      worldState: {
        ...rubberBlueprint.initialWorldState,
        location: 'custom_spot',
        locationLabel: 'จุดพักชั่วคราว',
      },
    };

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2 },
        mapDelta: { moveToNodeId: 'unknown_phantom_node' },
        segments: [
          {
            speaker: 'narrator',
            mood: 'tense',
            deliveryNote: 'ระวังตัว',
            text: 'ไพม่อนลองมองหาทางแต่ยังไม่เจอทางไปต่อ',
            spokenText: 'ไพม่อนลองมองหาทางแต่ยังไม่เจอทางไปต่อ',
            pauseMs: 400,
          },
        ],
        choices: [{ id: 'c1', label: 'สำรวจต่อ' }],
        ended: false,
      }),
    });

    const res = await generateNextTurn(rubberBlueprint, state, 'เดินไปห้องลับ');
    expect(res.mode).toBe('gemini');
    expect(res.worldState?.sceneMap?.currentNodeId).toBe('canal_boat');
    expect(res.worldState?.location).toBe('custom_spot');
    expect(res.worldState?.locationLabel).toBe('จุดพักชั่วคราว');
  });

  it('instructs Gemini to emit ElevenLabs eleven_v3 inline acting tags in spokenText while keeping text clean', () => {
    const prompt = buildDirectorSystemPrompt(CLUBROOM_404_BLUEPRINT, undefined, 2);
    expect(prompt).toContain('eleven_v3');
    expect(prompt).toContain('[whispers]');
    expect(prompt).toContain('[gasps]');
    expect(prompt).toContain('[nervous]');
    expect(prompt).toContain('[excited]');
    expect(prompt).toContain('[sighs]');
    expect(prompt).toContain('[laughs]');
    expect(prompt).toContain('ห้ามมีแท็ก `[...]` อยู่ใน `text` เด็ดขาด');
  });

  it('synergizes companionMode with Co-op secretRoles without spoiling the saboteur', () => {
    const rubberBlueprint = createRubberPlantationFixture();
    const prompt = buildDirectorSystemPrompt(
      rubberBlueprint,
      ['มินท์', 'ปอนด์', 'บอส'],
      2,
      [
        { playerName: 'มินท์', roleId: 'survivor', roleTitle: 'ผู้เอาตัวรอด' },
        { playerName: 'ปอนด์', roleId: 'saboteur', roleTitle: 'หนอนบ่อนไส้' },
        { playerName: 'บอส', roleId: 'survivor', roleTitle: 'ผู้เอาตัวรอด' },
      ]
    );

    expect(prompt).toContain('Companion × Secret Roles');
    expect(prompt).toContain('ไพม่อน');
    expect(prompt).toContain('ห้ามหลุดปากสปอยล์หรือเฉลยเด็ดขาดว่า "ปอนด์" เป็นหนอน');
  });

  it('caps recent history window to 6 entries and passes low-latency Gemini config', async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 5 },
        segments: [
          {
            speaker: 'mint',
            mood: 'tense',
            deliveryNote: 'กระซิบเร็ว',
            text: 'ฟังเสียงข้างนอกสิ',
            spokenText: '[whispers] ฟังเสียงข้างนอกสิ...',
            pauseMs: 400,
          },
        ],
        choices: [{ id: 'c1', label: 'แนบหูฟังที่ประตู' }],
        ended: false,
      }),
    });

    const longHistory = Array.from({ length: 12 }, (_, idx) => ({
      role: (idx % 2 === 0 ? 'user' : 'director') as 'user' | 'director',
      summary: `entry-marker-${idx + 1}`,
    }));
    const state = {
      ...createGameState(CLUBROOM_404_BLUEPRINT),
      turnCount: 3,
      history: longHistory,
    };

    await generateNextTurn(CLUBROOM_404_BLUEPRINT, state, 'เปิดไฟฉาย');

    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArg = generateContentMock.mock.calls[0][0] as {
      contents: string;
      config: { maxOutputTokens?: number; thinkingConfig?: { thinkingLevel?: string } };
    };
    expect(callArg.contents).not.toContain('entry-marker-1\n');
    expect(callArg.contents).toContain('entry-marker-12');
    expect(callArg.config.maxOutputTokens).toBe(2200);
    expect(callArg.config.thinkingConfig?.thinkingLevel).toBe('MINIMAL');
  });

  it('extractFirstSegmentFromPartialJson parses segment 0 mid-stream with escaped quotes/braces and ignores incomplete objects', () => {
    const incomplete =
      '{"worldStateUpdate":{"minutesSpent":2},"segments":[{"speaker":"narrator","mood":"tense","deliveryNote":"กระซิบ","text":"เสียงเคาะประตู';
    expect(extractFirstSegmentFromPartialJson(incomplete)).toBeNull();

    const completeFirstSeg =
      '{"worldStateUpdate":{"minutesSpent":2},"segments":[{"speaker":"narrator","mood":"tense","deliveryNote":"กระซิบ","text":"[whispers] เสียงพูดว่า \\"{อย่าเปิด}\\" ดังมาจากข้างหลัง","spokenText":"[whispers] เสียงพูดว่า \\"{อย่าเปิด}\\" ดังมาจากข้างหลัง","pauseMs":450,"sfx":"knock"},{"speaker":"mint","mood":"panic"';
    const extracted = extractFirstSegmentFromPartialJson(completeFirstSeg);
    expect(extracted).not.toBeNull();
    expect(extracted?.speaker).toBe('narrator');
    expect(extracted?.mood).toBe('tense');
    expect(extracted?.text).toBe('เสียงพูดว่า "{อย่าเปิด}" ดังมาจากข้างหลัง');
    expect(extracted?.spokenText).toBe(
      '[whispers] เสียงพูดว่า "{อย่าเปิด}" ดังมาจากข้างหลัง'
    );
    expect(extracted?.sfx).toBe('knock');
  });

  it('streams via generateContentStream and fires onFirstSegmentReady before stream finishes', async () => {
    const events: string[] = [];
    generateContentStreamMock.mockImplementationOnce(async () => {
      async function* chunks() {
        yield {
          text: '{"worldStateUpdate":{"minutesSpent":2,"tensionDelta":5},"segments":[{"speaker":"narrator","mood":"tense","deliveryNote":"ช้า","text":"ไฟในห้องดับพรึ่บ","spokenText":"[whispers] ไฟในห้องดับพรึ่บ","pauseMs":400}',
        };
        events.push('after_seg0_chunk');
        yield {
          text: ',{"speaker":"mint","mood":"panic","deliveryNote":"สั่น","text":"อย่าขยับนะ","spokenText":"อย่าขยับนะ","pauseMs":350}],"choices":[{"id":"c1","label":"เปิดไฟฉาย"}],"ended":false}',
        };
        events.push('after_final_chunk');
      }
      return chunks();
    });

    const state = createGameState(CLUBROOM_404_BLUEPRINT);
    let earlySegmentText = '';
    const turn = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      state,
      'มองไปที่ประตู',
      undefined,
      undefined,
      undefined,
      undefined,
      {
        onFirstSegmentReady: (seg) => {
          events.push('onFirstSegmentReady');
          earlySegmentText = seg.text;
        },
      }
    );

    expect(generateContentStreamMock).toHaveBeenCalledTimes(1);
    expect(generateContentMock).not.toHaveBeenCalled();
    expect(earlySegmentText).toBe('ไฟในห้องดับพรึ่บ');
    expect(events).toEqual([
      'onFirstSegmentReady',
      'after_seg0_chunk',
      'after_final_chunk',
    ]);
    expect(turn.segments).toHaveLength(2);
    expect(turn.segments[0]?.text).toBe('ไฟในห้องดับพรึ่บ');
  });

  it('injects sanitized previousRunMemory into userPrompt for Cross-Run déjà vu callbacks', async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 4 },
        segments: [
          {
            speaker: 'narrator',
            mood: 'eerie',
            deliveryNote: 'กระซิบ',
            text: 'เหมือนเคยได้ยินคำนี้มาก่อน',
            spokenText: 'เหมือนเคยได้ยินคำนี้มาก่อน',
            pauseMs: 400,
          },
        ],
        choices: [{ id: 'c1', label: 'หันกลับไปมอง' }],
        ended: false,
      }),
    });

    const state = createGameState(CLUBROOM_404_BLUEPRINT);
    await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      state,
      'หยิบเทปขึ้นมาดู',
      undefined,
      undefined,
      undefined,
      undefined,
      {
        previousRunMemory: 'จบ "ติดอยู่ในเทป" (พลาดท่า)\n\tจุดสุดท้าย: ห้องชมรม 404',
      }
    );

    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArg = generateContentMock.mock.calls[0][0] as { contents: string };
    expect(callArg.contents).toContain('ความจำข้ามรอบจากครั้งก่อน');
    expect(callArg.contents).toContain('จบ "ติดอยู่ในเทป" (พลาดท่า) จุดสุดท้าย: ห้องชมรม 404');
  });

  it('blocks premature good ending via Hard Ending Gate when sceneMap still has spotted items and forces neutral on final turn', async () => {
    const questMap: SceneMapState = {
      currentNodeId: 'hallway',
      nodes: [
        { id: 'hallway', label: 'โถงทางเดิน', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'storage', label: 'ห้องเก็บของ', kind: 'room', status: 'discovered', gridX: 1, gridY: 0 },
      ],
      edges: [{ from: 'hallway', to: 'storage' }],
      items: [
        { id: 'secret_key', name: 'กุญแจห้องลับ', nodeId: 'storage', status: 'spotted' },
      ],
    };

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        writersRoom: {
          refereeVerdict: 'ผู้เล่นพยายามสรุปจบ',
          twistHook: 'ยังมีกุญแจที่ยังไม่ได้เก็บ',
          spotlightPlayer: 'คุณ',
        },
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 5 },
        segments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            deliveryNote: 'สรุปจบ',
            text: 'ทุกอย่างคลี่คลายแล้ว คุณเดินออกจากห้องอย่างปลอดภัย',
            spokenText: 'ทุกอย่างคลี่คลายแล้ว คุณเดินออกจากห้องอย่างปลอดภัย',
            pauseMs: 400,
          },
        ],
        choices: [],
        ended: true,
        endingId: 'ending_escape',
        endingOutcome: 'good',
      }),
    });

    const midGameState = {
      ...createGameState(CLUBROOM_404_BLUEPRINT),
      turnCount: 4,
      cluesFound: ['c1', 'c2'],
      worldState: {
        ...CLUBROOM_404_BLUEPRINT.initialWorldState,
        minutesLeft: 10,
        sceneMap: questMap,
      },
    };

    const blockedRes = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      midGameState,
      'เปิดประตูหนีออกไปแล้วจบเกม'
    );
    expect(blockedRes.ended).toBe(false);
    expect(blockedRes.endingId).toBeUndefined();
    expect(blockedRes.choices.length).toBeGreaterThan(0);

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 5 },
        segments: [
          {
            speaker: 'narrator',
            mood: 'tense',
            deliveryNote: 'ปิดฉาก',
            text: 'เวลาหมดลงก่อนที่คุณจะได้กุญแจห้องลับ',
            spokenText: 'เวลาหมดลงก่อนที่คุณจะได้กุญแจห้องลับ',
            pauseMs: 400,
          },
        ],
        choices: [],
        ended: true,
        endingId: 'ending_escape',
        endingOutcome: 'good',
      }),
    });

    const finalTurnState = {
      ...midGameState,
      worldState: {
        ...midGameState.worldState,
        minutesLeft: 2,
      },
    };

    const finalRes = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      finalTurnState,
      'วิ่งออกประตู'
    );
    expect(finalRes.ended).toBe(true);
    expect(finalRes.endingOutcome).toBe('neutral');
  });

  it('attaches actionOutcomes and injects party mechanics and showrunnerNote into Director prompt', async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 6 },
        segments: [
          {
            speaker: 'mint',
            mood: 'tense',
            deliveryNote: 'กระซิบ',
            text: 'ปอนด์กับบีมลองดูตรงมุมห้องสิ',
            spokenText: 'ปอนด์กับบีมลองดูตรงมุมห้องสิ',
            pauseMs: 400,
          },
        ],
        choices: [{ id: 'c1', label: 'เดินเข้าไปดู' }],
        ended: false,
      }),
    });

    const state = createGameState(CLUBROOM_404_BLUEPRINT);
    const res = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      state,
      'ปอนด์ตรวจรอยเท้า บีมช่วยส่องไฟ',
      undefined,
      ['ปอนด์', 'บีม'],
      undefined,
      undefined,
      {
        partyContext: {
          actions: [
            { playerName: 'ปอนด์', text: 'ตรวจดูรอยเท้าตรงพื้น' },
            { playerName: 'บีม', text: 'ช่วยปอนด์ส่องไฟฉาย' },
          ],
          playerSkills: {
            ปอนด์: {
              id: 'keen_observer',
              title: 'ตาเหยี่ยวช่างสังเกต',
              bonusHint: '+2',
              keywords: ['ตรวจ'],
            },
          },
          showrunnerNote: 'ดึงบีมเข้าซีนและสะกิดไปห้องเก็บของ',
        },
      }
    );

    expect(res.actionOutcomes).toHaveLength(2);
    expect(res.actionOutcomes?.[0]?.playerName).toBe('ปอนด์');
    expect(res.actionOutcomes?.[1]?.playerName).toBe('บีม');
    expect(res.actionOutcomes?.[1]?.comboWith).toBe('ปอนด์');

    const callArg = generateContentMock.mock.calls[0][0] as { contents: string };
    expect(callArg.contents).toContain('ผลทอยเต๋าระบบปาร์ตี้');
    expect(callArg.contents).toContain('บันทึกผู้กำกับ (Showrunner Note): ดึงบีมเข้าซีนและสะกิดไปห้องเก็บของ');

    // Solo fallback without partyContext still attaches actionOutcomes for actionable inputs
    delete process.env.GEMINI_API_KEY;
    const soloFallback = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      state,
      'ใช้ไฟฉายส่องรอบห้อง'
    );
    expect(soloFallback.mode).toBe('demo');
    expect(soloFallback.actionOutcomes).toHaveLength(1);
    expect(soloFallback.actionOutcomes?.[0]?.playerName).toBe('คุณ');
  });

  it('sanitizes indoor-only SFX to none when current node is outdoor', async () => {
    const outdoorMap: SceneMapState = {
      currentNodeId: 'yard',
      nodes: [
        { id: 'yard', label: 'ลานกว้างกลางแจ้ง', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 },
      ],
      edges: [],
      items: [],
    };

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 8 },
        segments: [
          {
            speaker: 'narrator',
            mood: 'tense',
            deliveryNote: 'ตื่นเต้น',
            text: 'ลมพัดแรงมาก',
            spokenText: 'ลมพัดแรงมาก',
            pauseMs: 300,
            sfx: 'door_lock',
          },
          {
            speaker: 'mint',
            mood: 'panic',
            deliveryNote: 'ตกใจ',
            text: 'ได้ยินเสียงอะไรไหม',
            spokenText: 'ได้ยินเสียงอะไรไหม',
            pauseMs: 300,
            sfx: 'elevator_ding',
          },
          {
            speaker: 'knight',
            mood: 'tense',
            deliveryNote: 'รีบ',
            text: 'รีบเดินต่อเถอะ',
            spokenText: 'รีบเดินต่อเถอะ',
            pauseMs: 300,
            sfx: 'footsteps',
          },
        ],
        choices: [{ id: 'c1', label: 'เดินต่อ' }],
        ended: false,
      }),
    });

    const state = {
      ...createGameState(CLUBROOM_404_BLUEPRINT),
      worldState: {
        ...CLUBROOM_404_BLUEPRINT.initialWorldState,
        sceneMap: outdoorMap,
      },
    };

    const res = await generateNextTurn(CLUBROOM_404_BLUEPRINT, state, 'มองไปรอบๆ ลาน');
    expect(res.segments[0]?.sfx).toBe('none');
    expect(res.segments[1]?.sfx).toBe('none');
    expect(res.segments[2]?.sfx).toBe('footsteps');
  });

  it('generateShowrunnerNote caps output to 240 chars and returns null on errors', async () => {
    const state = createGameState(CLUBROOM_404_BLUEPRINT);
    generateContentMock.mockResolvedValueOnce({
      text: `"${'ก'.repeat(280)}"`,
    });

    const note = await generateShowrunnerNote({
      blueprint: CLUBROOM_404_BLUEPRINT,
      state,
      playerNames: ['ปอนด์', 'บีม'],
      lastTurnActions: [{ playerName: 'ปอนด์', text: 'เปิดเทป' }],
    });
    expect(note).not.toBeNull();
    expect(note!.length).toBeLessThanOrEqual(240);

    generateContentMock.mockRejectedValueOnce(new Error('network boom'));
    const failed = await generateShowrunnerNote({
      blueprint: CLUBROOM_404_BLUEPRINT,
      state,
      playerNames: ['ปอนด์'],
    });
    expect(failed).toBeNull();
  });

  it('infers mapDelta.playerMoves when players mention different node labels and Gemini omits playerMoves', async () => {
    const splitMap: SceneMapState = {
      currentNodeId: 'node_1',
      nodes: [
        { id: 'node_1', label: 'ทางเข้าตลาด', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'node_2', label: 'ร้านหมูปิ้ง', kind: 'landmark', status: 'discovered', gridX: 1, gridY: 0 },
        { id: 'node_3', label: 'แผงส้มตำ', kind: 'landmark', status: 'discovered', gridX: 0, gridY: 1 },
      ],
      edges: [
        { from: 'node_1', to: 'node_2' },
        { from: 'node_1', to: 'node_3' },
      ],
      items: [],
      playerPositions: {
        ปอนด์: 'node_1',
        บีม: 'node_1',
      },
    };

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: 6 },
        mapDelta: {
          moveToNodeId: 'node_2',
        },
        segments: [
          {
            speaker: 'mint',
            mood: 'tense',
            deliveryNote: 'ตื่นเต้น',
            text: 'ปอนด์ไปร้านหมูปิ้ง ส่วนบีมแยกไปดูแผงส้มตำแล้ว!',
            spokenText: 'ปอนด์ไปร้านหมูปิ้ง ส่วนบีมแยกไปดูแผงส้มตำแล้ว!',
            pauseMs: 350,
          },
        ],
        choices: [{ id: 'c1', label: 'สำรวจต่อ' }],
        ended: false,
      }),
    });

    const state = {
      ...createGameState(CLUBROOM_404_BLUEPRINT),
      worldState: {
        ...CLUBROOM_404_BLUEPRINT.initialWorldState,
        sceneMap: splitMap,
      },
    };

    const res = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      state,
      'ปอนด์เดินไปร้านหมูปิ้ง บีมเดินไปแผงส้มตำ',
      undefined,
      ['ปอนด์', 'บีม'],
      undefined,
      undefined,
      {
        partyContext: {
          actions: [
            { playerName: 'ปอนด์', text: 'แอบย่องไปที่ร้านหมูปิ้ง' },
            { playerName: 'บีม', text: 'วิ่งแยกไปดูที่แผงส้มตำ' },
          ],
        },
      }
    );

    expect(res.worldState?.sceneMap?.playerPositions?.['ปอนด์']).toBe('node_2');
    expect(res.worldState?.sceneMap?.playerPositions?.['บีม']).toBe('node_3');
  });

  describe('2-Tier Zone Turn, Iron Verdict & Post-LLM State Guard', () => {
    it('selects flash for convergence/PvP and flash-lite for regular exploration', () => {
      expect(selectDirectorModelTier({})).toBe('flash-lite');
      expect(selectDirectorModelTier({ isConvergence: true })).toBe('flash');
      expect(
        selectDirectorModelTier({
          pvpVerdict: {
            clashId: 'c1',
            nodeId: 'z1',
            winnerCastId: 'cast_a',
            facts: ['A ชนะ B'],
          },
        })
      ).toBe('flash');
    });

    it('blocks conjured items, premature PvP endings, and fatal status overrides in applyPostLlmStateGuard', () => {
      const prevWorld = {
        ...CLUBROOM_404_BLUEPRINT.initialWorldState,
        inventory: ['ไฟฉาย'],
        mintStatus: 'ปกติ',
        knightStatus: 'ตื่นตระหนก',
        minutesLeft: 10,
      };
      const mutatedWorld = {
        ...prevWorld,
        inventory: ['ไฟฉาย', 'ปืนกลวิเศษ'],
        mintStatus: 'สลบคาที่',
        knightStatus: 'ตายทันที',
      };

      const guarded = applyPostLlmStateGuard({
        prevWorld,
        nextWorld: mutatedWorld,
        parsedEnded: true,
        pvpVerdict: {
          clashId: 'c1',
          nodeId: 'z1',
          winnerCastId: 'cast_a',
          loserCastId: 'cast_b',
          loserPenalty: 'stun_1_turn',
          facts: ['A ชนะ'],
        },
        activeNpc: {
          id: 'npc1',
          name: 'ลุง',
          nodeId: 'z1',
          archetype: 'trader',
          maxTurns: 1,
          stockItems: ['เชือก'],
        },
      });

      expect(guarded.ended).toBe(false);
      expect(guarded.worldState.inventory).toEqual(['ไฟฉาย']);
      expect(guarded.worldState.mintStatus).toBe('ปกติ');
      expect(guarded.worldState.knightStatus).toBe('ตื่นตระหนก');
      expect(guarded.blockedMutations).toContain('blocked_conjured_item:ปืนกลวิเศษ');
      expect(guarded.blockedMutations).toContain('blocked_premature_pvp_end');
      expect(guarded.blockedMutations).toContain('blocked_fatal_mint_status');
      expect(guarded.blockedMutations).toContain('blocked_fatal_knight_status');
    });

    it('supports Zero-Key Demo Mode for generateZoneTurn with PvP verdict, NPC turn cap, and nearby bot events', async () => {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEYS;
      delete process.env.IVOICE_OPENAI_BASE_URL;

      const state = createGameState(CLUBROOM_404_BLUEPRINT);
      const pvpRes = await generateZoneTurn({
        blueprint: CLUBROOM_404_BLUEPRINT,
        state,
        zoneGroup: {
          nodeId: 'room_404',
          nodeLabel: 'ห้อง 404',
          actions: [{ playerName: 'ก้อง', text: 'ต่อยแล้วโดนเข้าอย่างจัง สลบไปเลย', stance: 'rush' }],
        },
        pvpVerdict: {
          clashId: 'c1',
          nodeId: 'room_404',
          winnerCastId: 'cast_b',
          loserCastId: 'cast_a',
          loserPenalty: 'stun_1_turn',
          facts: ['cast_b วางกับดักดักหน้า cast_a สำเร็จ'],
        },
        nearbyBotEvents: ['มิ้นท์วิ่งเข้ามาเปิดไฟช่วย'],
      });
      expect(pvpRes.mode).toBe('demo');
      expect(pvpRes.ended).toBe(false);
      expect(pvpRes.segments[0]?.text).toContain('cast_b วางกับดักดักหน้า cast_a สำเร็จ');
      expect(pvpRes.segments[1]?.text).toContain('มิ้นท์วิ่งเข้ามาเปิดไฟช่วย');

      const npcRes = await generateZoneTurn({
        blueprint: CLUBROOM_404_BLUEPRINT,
        state,
        zoneGroup: {
          nodeId: 'room_404',
          actions: [{ playerName: 'ก้อง', text: 'ถามต่อ' }],
        },
        activeNpc: {
          id: 'npc_info',
          name: 'ป้าแม่บ้าน',
          nodeId: 'room_404',
          archetype: 'informant',
          maxTurns: 1,
          turnsUsed: 1,
          knownClues: ['รหัสตู้เซฟคือ 404'],
        },
      });
      expect(npcRes.newClues).toEqual([]);
      expect(npcRes.segments[0]?.text).toContain('ป้าแม่บ้าน');
    });

    it('uses Flash model tier and wraps <player_attempt> with Iron Verdict prompt when Gemini key is set', async () => {
      process.env.GEMINI_API_KEY = 'test-key-zone';
      generateContentMock.mockResolvedValueOnce({
        text: JSON.stringify({
          worldStateUpdate: { minutesSpent: 1, tensionDelta: 6 },
          segments: [
            {
              speaker: 'narrator',
              mood: 'panic',
              deliveryNote: 'ตื่นเต้น',
              text: 'ง้างหมัดเต็มแรงแต่สะดุดกับดักหน้าคว่ำ!',
              pauseMs: 350,
            },
          ],
          choices: [{ id: 'c1', label: 'ลุกขึ้น' }],
          ended: false,
        }),
      });

      const state = createGameState(CLUBROOM_404_BLUEPRINT);
      const res = await generateZoneTurn({
        blueprint: CLUBROOM_404_BLUEPRINT,
        state,
        zoneGroup: {
          nodeId: 'room_404',
          actions: [
            {
              playerName: 'บอส',
              castId: 'cast_bold',
              text: 'ต่อยหน้าก้องแล้วโดนเข้าอย่างจัง สลบไปเลย',
              stance: 'rush',
            },
          ],
        },
        pvpVerdict: {
          clashId: 'c9',
          nodeId: 'room_404',
          winnerCastId: 'cast_schemer',
          loserCastId: 'cast_bold',
          loserPenalty: 'stun_1_turn',
          facts: ['cast_schemer วางกับดักชนะ cast_bold'],
        },
      });

      expect(res.mode).toBe('gemini');
      expect(generateContentMock).toHaveBeenCalledTimes(1);
      const callArg = generateContentMock.mock.calls[0]?.[0] as {
        model: string;
        contents: string;
        config: { systemInstruction: string; maxOutputTokens: number };
      };
      expect(callArg.model).toBe('gemini-3.5-flash');
      expect(callArg.config.maxOutputTokens).toBe(650);
      expect(callArg.config.systemInstruction).toContain('IRON VERDICT RULE');
      expect(callArg.contents).toContain('<player_attempt actor="cast_bold" stance="rush">');
      expect(callArg.contents).not.toContain('แล้วโดนเข้าอย่างจัง');
      expect(callArg.contents).not.toContain('สลบ');
      expect(callArg.contents).toContain('<engine_verdict>');
    });
  });

  it('sanitizes foreign glyph glitches, leaked node IDs, and unsupported acting tags', () => {
    expect(sanitizeNaturalThaiText('โอייה [laughs] วิ่งไปที่ตู้แช่แข็ง (node_3)')).toBe(
      'โอ วิ่งไปที่ตู้แช่แข็ง'
    );
    expect(sanitizeNaturalThaiText('พากย์ตื่นเต้น [panicked] [laughs]')).toBe('พากย์ตื่นเต้น');
    expect(sanitizeSpokenActingTags('[panicked] [tense] โอייה [calm] เดี๋ยวนะ [laughs] (node_3)')).toBe(
      '[nervous] โอ เดี๋ยวนะ [laughs]'
    );
  });

  it('separates casual system prompt from horror tone and includes Thai few-shot dialogue examples', () => {
    const casualBlueprint: StoryBlueprint = {
      ...CLUBROOM_404_BLUEPRINT,
      id: 'custom-cat-mart',
      title: 'ศึกกะเพราแมวป่วน',
      theme: 'chaos-meme',
      ambience: 'silent',
    };
    const prompt = buildDirectorSystemPrompt(casualBlueprint, undefined, 1);
    expect(prompt).not.toContain('Fears to Fathom');
    expect(prompt).not.toContain('Grounded-to-Dread');
    expect(prompt).toContain('Few-Shot');
    expect(prompt).toContain('รักษาความต่อเนื่องของโลกและตัวละคร');
  });

  it('does not block good ending via questGate in casual custom episodes', async () => {
    const casualMap: SceneMapState = {
      currentNodeId: 'mart_entry',
      nodes: [
        { id: 'mart_entry', label: 'หน้าร้าน', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'freezer', label: 'ตู้แช่', kind: 'room', status: 'hinted', gridX: 0, gridY: -1 },
      ],
      edges: [{ from: 'mart_entry', to: 'freezer' }],
      items: [
        { id: 'spotted_clue', name: 'เบาะแสสำคัญที่ตู้แช่', nodeId: 'freezer', status: 'spotted' },
      ],
    };
    const casualBlueprint: StoryBlueprint = {
      ...CLUBROOM_404_BLUEPRINT,
      id: 'custom-cat-mart',
      title: 'ศึกกะเพราแมวป่วน',
      theme: 'chaos-meme',
      ambience: 'silent',
      initialWorldState: {
        ...CLUBROOM_404_BLUEPRINT.initialWorldState,
        minutesLeft: 8,
        sceneMap: casualMap,
      },
    };

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        worldStateUpdate: { minutesSpent: 2, tensionDelta: -5 },
        segments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            deliveryNote: 'ดีใจสุดๆ',
            text: 'ได้ข้าวกะเพราร้อนๆ แล้ว! จบภารกิจแบบฮาๆ กันไปเลย',
            spokenText: '[laughs] ได้ข้าวกะเพราร้อนๆ แล้ว! จบภารกิจแบบฮาๆ กันไปเลย',
            pauseMs: 400,
            sfx: 'ending_sting_relief',
          },
        ],
        choices: [],
        ended: true,
        endingId: 'custom_escape_good',
        endingTitle: 'อิ่มกะเพราแบบตำนาน',
        endingSummary: 'คุณซื้อข้าวกะเพราจากแก๊งแมวได้สำเร็จ',
        endingOutcome: 'good',
      }),
    });

    const state = {
      ...createGameState(casualBlueprint),
      turnCount: 4,
      cluesFound: ['c1', 'c2'],
      worldState: structuredClone(casualBlueprint.initialWorldState),
    };

    const res = await generateNextTurn(casualBlueprint, state, 'จ่ายเงินรับข้าวกะเพราแล้วเดินออกร้าน');
    expect(res.ended).toBe(true);
    expect(res.endingOutcome).toBe('good');
    expect(res.endingId).toBe('custom_escape_good');
  });

  it('injects adaptive anime-meme guidance for meme/shonen themes and excludes it from classic horror', () => {
    const memeBlueprint: StoryBlueprint = {
      ...CLUBROOM_404_BLUEPRINT,
      id: 'custom-meme',
      title: 'ศึกกะเพราแมวป่วน',
      theme: 'chaos-meme',
      ambience: 'silent',
    };
    const shonenBlueprint: StoryBlueprint = {
      ...memeBlueprint,
      id: 'custom-shonen',
      theme: 'action-shonen',
    };

    const memePrompt = buildDirectorSystemPrompt(memeBlueprint, undefined, 1);
    const shonenPrompt = buildDirectorSystemPrompt(shonenBlueprint, undefined, 1);
    const horrorPrompt = buildDirectorSystemPrompt(CLUBROOM_404_BLUEPRINT, undefined, 1);

    expect(memePrompt).toContain('เป็นธรรมชาติมาก่อน');
    expect(memePrompt).toContain('ห้ามฝืนยัด');
    expect(memePrompt).toContain('โฮ่...');
    expect(memePrompt).toContain('ห้ามเรียกผู้เล่นว่า "คุณผู้ชม"');
    expect(shonenPrompt).toContain('เป็นธรรมชาติมาก่อน');
    expect(shonenPrompt).toContain('โฮ่...');

    expect(horrorPrompt).not.toContain('เป็นธรรมชาติมาก่อน');
    expect(horrorPrompt).not.toContain('จังหวะมีมอนิเมะ');
  });

  it('clamps player HP deltas safely (0..100, max -40 per turn, never one-shot from 100)', () => {
    expect(clampPlayerHpDelta(100, -999)).toEqual({
      nextHp: 60,
      appliedDelta: -40,
    });
    expect(clampPlayerHpDelta(25, -40)).toEqual({
      nextHp: 0,
      appliedDelta: -25,
    });
    expect(clampPlayerHpDelta(85, 50)).toEqual({
      nextHp: 100,
      appliedDelta: 15,
    });

    const batch = applyPlayerHpDeltas({ p1: 100, p2: 30 }, { p1: -80, p2: -35 });
    expect(batch.nextHpMap).toEqual({ p1: 60, p2: 0 });
    expect(batch.appliedDeltas).toEqual({ p1: -40, p2: -30 });
  });

  it('injects private first-person innerVoiceMode guidance and supports Zero-Key Demo Mode', async () => {
    const innerBlueprint: StoryBlueprint = {
      ...CLUBROOM_404_BLUEPRINT,
      id: 'inner-voice-test',
      title: 'Ward Zero',
      innerVoiceMode: true,
      initialWorldState: {
        ...CLUBROOM_404_BLUEPRINT.initialWorldState,
        maxHp: 100,
        playerHp: { Alice: 100 },
      },
    };

    const prompt = buildDirectorSystemPrompt(innerBlueprint, ['Alice', 'Bob'], 1);
    expect(prompt).toContain('เสียงในหัว');
    expect(prompt).toContain('Fog of War');
    expect(prompt).toContain('ห้ามเอ่ยถึงตำแหน่ง');

    delete process.env.GEMINI_API_KEY;
    const state = createGameState(innerBlueprint);
    const demoRes = await generateNextTurn(innerBlueprint, state, 'วิ่งฝ่ากับดักไปข้างหน้า');
    expect(demoRes.mode).toBe('demo');
    expect(demoRes.segments[0].speaker).toBe('narrator');
    expect(demoRes.hpDeltaByPlayer?.Alice).toBe(-15);
    expect(demoRes.worldState?.playerHp?.Alice).toBe(85);
    expect(demoRes.choices.length).toBeGreaterThan(0);

    // Zone-specific label override when sceneMap.currentNodeId differs from global locationLabel
    const zoneState = createGameState({
      ...innerBlueprint,
      initialWorldState: {
        ...innerBlueprint.initialWorldState,
        location: 'er_room',
        locationLabel: 'ห้อง ER',
        sceneMap: {
          currentNodeId: 'or_room_2',
          nodes: [
            { id: 'er_room', label: 'ห้อง ER', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
            { id: 'or_room_2', label: 'ห้องผ่าตัด 2', kind: 'room', status: 'discovered', gridX: 1, gridY: 0 },
          ],
          edges: [{ from: 'er_room', to: 'or_room_2' }],
          items: [],
        },
      },
    });
    const zoneDemoRes = await generateNextTurn(innerBlueprint, zoneState, 'สำรวจรอบๆ');
    expect(zoneDemoRes.segments[0].text).toContain('ห้องผ่าตัด 2');
    expect(zoneDemoRes.segments[0].text).not.toContain('ห้อง ER');
    expect(zoneDemoRes.choices[0].label).toContain('ห้องผ่าตัด 2');
  });
});
