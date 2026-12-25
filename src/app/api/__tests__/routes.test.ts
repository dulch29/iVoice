import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/server', async () => {
  const actual = await vi.importActual<typeof import('next/server')>('next/server');
  return {
    ...actual,
    connection: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/ai/tts', () => ({
  synthesizeSpeech: vi.fn(),
  prewarmFirstSegmentTts: vi.fn(),
  prewarmSegmentTts: vi.fn(),
  getTtsRoutingMode: vi.fn(() => 'balanced'),
  isLocalTtsConfigured: vi.fn(() => false),
  isAzureTtsConfigured: vi.fn(() => false),
  isOpenAiTtsConfigured: vi.fn(() => false),
}));

vi.mock('@/lib/ai/director', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ai/director')>();
  return {
    ...actual,
    generateNextTurn: vi.fn(),
  };
});

import {
  prewarmFirstSegmentTts,
  prewarmSegmentTts,
  synthesizeSpeech,
} from '@/lib/ai/tts';
import { generateNextTurn } from '@/lib/ai/director';
import {
  BYOK_ELEVENLABS_HEADER,
  getByokElevenLabsKey,
  resetElevenLabsKeysForTests,
} from '@/lib/ai/elevenlabs-keys';
import {
  BYOK_GEMINI_HEADER,
  getByokGeminiKey,
  resetGeminiKeysForTests,
} from '@/lib/ai/gemini-keys';
import { DEFAULT_STORY_ID } from '@/stories/registry';
import {
  resetRoomStoreForTests,
  createRoom,
  openPvpClash,
  startRoom,
} from '@/lib/multiplayer/room-store';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import { resetRateLimitStoreForTests } from '@/lib/security/rate-limit';
import { GET as healthGet } from '../health/route';
import {
  GET as roomGet,
  POST as roomPost,
  maxDuration as roomMaxDuration,
} from '../rooms/[code]/route';
import {
  POST as actionPost,
  maxDuration as actionMaxDuration,
} from '../rooms/[code]/action/route';
import {
  POST as castPost,
  maxDuration as castMaxDuration,
} from '../rooms/[code]/cast/route';
import {
  POST as clashPost,
  maxDuration as clashMaxDuration,
} from '../rooms/[code]/clash/route';
import { POST as turnPost, maxDuration as turnMaxDuration } from '../story/turn/route';
import { maxDuration as generateMaxDuration } from '../story/generate/route';
import { POST as ttsPost, maxDuration as ttsMaxDuration } from '../voice/tts/route';

const mockedSynthesizeSpeech = vi.mocked(synthesizeSpeech);
const mockedPrewarmFirstSegmentTts = vi.mocked(prewarmFirstSegmentTts);
const mockedGenerateNextTurn = vi.mocked(generateNextTurn);

describe('API route hardening', () => {
  const origNodeEnv = process.env.NODE_ENV;
  const origAccessCode = process.env.IVOICE_ACCESS_CODE;
  const origGeminiKeys = process.env.GEMINI_API_KEYS;
  const origGeminiKey = process.env.GEMINI_API_KEY;
  const origElKeys = process.env.ELEVENLABS_API_KEYS;
  const origElKey = process.env.ELEVENLABS_API_KEY;
  const origPluginKeys = process.env.IVOICE_PLUGIN_API_KEYS;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    resetRoomStoreForTests();
    resetGeminiKeysForTests();
    resetElevenLabsKeysForTests();
    mockedSynthesizeSpeech.mockReset();
    mockedPrewarmFirstSegmentTts.mockReset();
    mockedGenerateNextTurn.mockReset();
    delete process.env.IVOICE_ACCESS_CODE;
    delete process.env.IVOICE_PLUGIN_API_KEYS;
  });

  afterEach(() => {
    resetRateLimitStoreForTests();
    resetRoomStoreForTests();
    resetGeminiKeysForTests();
    resetElevenLabsKeysForTests();
    vi.restoreAllMocks();
    vi.stubEnv('NODE_ENV', origNodeEnv ?? 'test');
    if (origAccessCode === undefined) delete process.env.IVOICE_ACCESS_CODE;
    else process.env.IVOICE_ACCESS_CODE = origAccessCode;
    if (origGeminiKeys === undefined) delete process.env.GEMINI_API_KEYS;
    else process.env.GEMINI_API_KEYS = origGeminiKeys;
    if (origGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origGeminiKey;
    if (origElKeys === undefined) delete process.env.ELEVENLABS_API_KEYS;
    else process.env.ELEVENLABS_API_KEYS = origElKeys;
    if (origElKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = origElKey;
    if (origPluginKeys === undefined) delete process.env.IVOICE_PLUGIN_API_KEYS;
    else process.env.IVOICE_PLUGIN_API_KEYS = origPluginKeys;
  });

  describe('maxDuration exports', () => {
    it('exports maxDuration = 60 on long-running routes', () => {
      expect(turnMaxDuration).toBe(60);
      expect(generateMaxDuration).toBe(60);
      expect(ttsMaxDuration).toBe(60);
      expect(roomMaxDuration).toBe(60);
      expect(actionMaxDuration).toBe(60);
      expect(castMaxDuration).toBe(60);
      expect(clashMaxDuration).toBe(60);
    });
  });

  describe('/api/rooms cast, zone action, and clash routes', () => {
    it('supports select_cast, action with nodeId, and POST /api/rooms/[code]/clash validation', async () => {
      const castBp = {
        ...CLUBROOM_404_BLUEPRINT,
        id: 'api-cast-story',
        playableCast: [
          {
            id: 'cast_a',
            name: 'เอ',
            title: 'สายบวก',
            personality: 'กล้า',
            archetype: 'bold' as const,
            startingNodeId: 'z1',
            startingItems: [],
            skill: { id: 's1', title: 'ลุย', bonusHint: '+2', keywords: ['ลุย'] },
          },
          {
            id: 'cast_b',
            name: 'บี',
            title: 'สายลับ',
            personality: 'ระวัง',
            archetype: 'schemer' as const,
            startingNodeId: 'z1',
            startingItems: [],
            skill: { id: 's2', title: 'หลบ', bonusHint: '+2', keywords: ['หลบ'] },
          },
        ],
      };

      const created = await createRoom({
        hostName: 'โฮสต์',
        storyId: castBp.id,
        customBlueprint: castBp,
      });

      const selectRes = await roomPost(
        new Request(`http://localhost/api/rooms/${created.code}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ivoice-player': created.playerId,
          },
          body: JSON.stringify({ action: 'select_cast', castId: 'cast_a' }),
        }),
        { params: Promise.resolve({ code: created.code }) }
      );
      expect(selectRes.status).toBe(200);
      const selectData = (await selectRes.json()) as {
        room: { players: Array<{ castId?: string }> };
      };
      expect(selectData.room.players[0]?.castId).toBe('cast_a');

      // Dedicated POST /api/rooms/[code]/cast route used by MultiplayerLobby
      const castRouteRes = await castPost(
        new Request(`http://localhost/api/rooms/${created.code}/cast`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ivoice-player': created.playerId,
          },
          body: JSON.stringify({ castId: 'cast_b' }),
        }),
        { params: Promise.resolve({ code: created.code }) }
      );
      expect(castRouteRes.status).toBe(200);
      const castRouteData = (await castRouteRes.json()) as {
        room: { selfCastId?: string | null };
      };
      expect(castRouteData.room.selfCastId).toBe('cast_b');

      // Switch back to cast_a for the clash assertion below
      await castPost(
        new Request(`http://localhost/api/rooms/${created.code}/cast`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ivoice-player': created.playerId,
          },
          body: JSON.stringify({ castId: 'cast_a' }),
        }),
        { params: Promise.resolve({ code: created.code }) }
      );

      await startRoom(created.code, created.playerId);

      // Action route with nodeId (and mocked generateNextTurn)
      mockedGenerateNextTurn.mockResolvedValueOnce({
        clockTime: '23:25',
        currentBeat: 2,
        tensionDelta: 5,
        segments: [
          { speaker: 'narrator', mood: 'tense', deliveryNote: 'low', text: 'ต่อ', pauseMs: 300 },
        ],
        choices: [],
        ended: false,
        mode: 'demo',
      });
      const actionRes = await actionPost(
        new Request(`http://localhost/api/rooms/${created.code}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ivoice-player': created.playerId,
          },
          body: JSON.stringify({ text: 'เดินหน้า', nodeId: 'z1' }),
        }),
        { params: Promise.resolve({ code: created.code }) }
      );
      expect(actionRes.status).toBe(200);

      // Clash endpoint rejects oversized actionText (>120)
      const badClashRes = await clashPost(
        new Request(`http://localhost/api/rooms/${created.code}/clash`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ivoice-player': created.playerId,
          },
          body: JSON.stringify({
            clashId: 'c1',
            stance: 'rush',
            actionText: 'ก'.repeat(121),
          }),
        }),
        { params: Promise.resolve({ code: created.code }) }
      );
      expect(badClashRes.status).toBe(400);

      await openPvpClash(created.code, created.playerId, {
        nodeId: 'z1',
        participants: ['cast_a', 'cast_b'],
        clashId: 'clash-api-1',
      });

      const okClashRes = await clashPost(
        new Request(`http://localhost/api/rooms/${created.code}/clash`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ivoice-player': created.playerId,
          },
          body: JSON.stringify({
            clashId: 'clash-api-1',
            stance: 'stealth',
            actionText: 'ย่องหลบหลังตู้',
          }),
        }),
        { params: Promise.resolve({ code: created.code }) }
      );
      expect(okClashRes.status).toBe(200);
      const clashData = (await okClashRes.json()) as {
        resolved: boolean;
        verdict?: { winnerCastId: string };
      };
      // cast_b is a bot schemer -> defaults to 'trap'; stealth beats trap
      expect(clashData.resolved).toBe(true);
      expect(clashData.verdict?.winnerCastId).toBe('cast_a');
    });
  });

  describe('/api/voice/tts validation', () => {
    it('rejects invalid voiceName with 400', async () => {
      const req = new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'สวัสดีครับ',
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'whisper',
          voiceName: 'NotAValidVoice',
        }),
      });
      const res = await ttsPost(req);
      expect(res.status).toBe(400);
      expect(mockedSynthesizeSpeech).not.toHaveBeenCalled();
    });

    it('rejects oversized deliveryNote (>180 chars) and text (>500 chars) with 400', async () => {
      const reqNote = new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'สวัสดีครับ',
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'x'.repeat(181),
        }),
      });
      expect((await ttsPost(reqNote)).status).toBe(400);

      const reqText = new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'ก'.repeat(501),
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'calm',
        }),
      });
      expect((await ttsPost(reqText)).status).toBe(400);
    });

    it('accepts allowlisted voiceName and optional previousText/nextText', async () => {
      mockedSynthesizeSpeech.mockResolvedValueOnce({
        audioBase64: 'AAAA',
        mimeType: 'audio/mpeg',
        provider: 'elevenlabs',
      });

      const req = new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId: 'clubroom-404',
          text: 'สวัสดีครับ',
          spokenText: '[whispers] สวัสดีครับ',
          speaker: 'narrator',
          mood: 'whisper',
          deliveryNote: 'soft whisper',
          voiceName: 'Charon',
          previousText: 'ก่อนหน้านี้',
          nextText: 'ต่อไปนี้',
        }),
      });
      const res = await ttsPost(req);
      expect(res.status).toBe(200);
      expect(mockedSynthesizeSpeech).toHaveBeenCalledTimes(1);
    });
  });

  describe('/api/rooms/[code] GET headers & error handling', () => {
    it('sets Cache-Control and Vary headers and returns 400 JSON on invalid room code', async () => {
      const badReq = new Request('http://localhost/api/rooms/INVALID_CODE');
      const badRes = await roomGet(badReq, {
        params: Promise.resolve({ code: 'INVALID_CODE' }),
      });
      expect(badRes.status).toBe(400);
      expect(badRes.headers.get('cache-control')).toContain('no-store');
      expect(badRes.headers.get('vary')).toContain('x-ivoice-player');

      const created = await createRoom({
        hostName: 'Host',
        storyId: 'clubroom-404',
      });
      const okReq = new Request(`http://localhost/api/rooms/${created.code}`, {
        headers: { 'x-ivoice-player': created.playerId },
      });
      const okRes = await roomGet(okReq, {
        params: Promise.resolve({ code: created.code }),
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get('cache-control')).toBe('no-store, private, max-age=0');
      expect(okRes.headers.get('vary')).toBe('x-ivoice-player, x-ivoice-code');
      const body = (await okRes.json()) as { room: { blueprint: { truthSheet: string } } };
      expect(body.room.blueprint.truthSheet).toBe('');
    });
  });

  describe('/api/health', () => {
    it('sets Cache-Control: no-store, reports storageMode, and hides sensitive fields in production', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      process.env.IVOICE_ACCESS_CODE = 'top-secret';

      const req = new Request('http://localhost/api/health');
      const res = await healthGet(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');

      const data = (await res.json()) as Record<string, unknown>;
      expect(data.ok).toBe(true);
      expect(data.storageMode).toBe('memory');
      expect(data.passcodeEnabled).toBeUndefined();
      expect(data.geminiKeysCount).toBeUndefined();
      expect(data.elevenLabsKeysCount).toBeUndefined();
      expect(data.pools).toBeUndefined();
      expect(data.pluginLicenseEnabled).toBeUndefined();
      expect(data.probe).toBeUndefined();
    });

    it('exposes pools, pluginLicenseEnabled, and ?probe=1 live probe in diagnostics mode without leaking keys', async () => {
      vi.stubEnv('NODE_ENV', 'test');
      process.env.GEMINI_API_KEYS = 'gem-secret-1,gem-secret-2';
      process.env.ELEVENLABS_API_KEYS = 'el-secret-1';
      process.env.IVOICE_PLUGIN_API_KEYS = 'iv_live_testkey';

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('api.elevenlabs.io/v1/user/subscription')) {
          return new Response(
            JSON.stringify({ character_count: 2500, character_limit: 10000 }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (url.includes('generativelanguage.googleapis.com/v1beta/models')) {
          return new Response(JSON.stringify({ models: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      });

      const req = new Request('http://localhost/api/health?probe=1');
      const res = await healthGet(req);
      expect(res.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      const data = (await res.json()) as Record<string, unknown>;
      const rawJson = JSON.stringify(data);
      expect(rawJson).not.toContain('gem-secret-1');
      expect(rawJson).not.toContain('el-secret-1');
      expect(rawJson).not.toContain('iv_live_testkey');

      expect(data.pluginLicenseEnabled).toBe(true);
      expect(data.pools).toEqual({
        gemini: { total: 2, ready: 2, coolingDown: 0 },
        elevenlabs: { total: 1, ready: 1, coolingDown: 0 },
      });
      expect(data.probe).toEqual({
        elevenlabsRemainingChars: 7500,
        elevenlabsKeys: [{ index: 1, status: 'ok', remainingChars: 7500 }],
        geminiLiveOk: true,
      });
    });
  });

  describe('/api/story/turn schema, prewarm, and BYOK headers', () => {
    it('accepts optional crisisCount/whisperCount, calls prewarmFirstSegmentTts, and propagates BYOK headers', async () => {
      let seenByokGemini: string | undefined;
      mockedGenerateNextTurn.mockImplementationOnce(async (blueprint) => {
        seenByokGemini = getByokGeminiKey();
        expect(blueprint.id).toBe(DEFAULT_STORY_ID);
        return {
          clockTime: '23:25',
          currentBeat: 2,
          tensionDelta: 5,
          segments: [
            {
              speaker: 'narrator',
              mood: 'tense',
              deliveryNote: 'low',
              text: 'ทดสอบ',
              pauseMs: 300,
            },
          ],
          choices: [{ id: '1', label: 'ต่อ' }],
          ended: false,
          mode: 'demo',
        };
      });

      const req = new Request('http://localhost/api/story/turn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [BYOK_GEMINI_HEADER]: 'byok-gem-header',
          [BYOK_ELEVENLABS_HEADER]: 'byok-el-header',
        },
        body: JSON.stringify({
          playerInput: 'สำรวจห้อง',
          state: {
            storyId: DEFAULT_STORY_ID,
            clockTime: '23:20',
            currentBeat: 1,
            turnCount: 1,
            tension: 25,
            trust: { mint: 50, knight: 50 },
            cluesFound: [],
            history: [],
            crisisCount: 1,
            whisperCount: 2,
            ended: false,
          },
        }),
      });
      const res = await turnPost(req);
      expect(res.status).toBe(200);
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(1);
      expect(seenByokGemini).toBe('byok-gem-header');
      expect(mockedPrewarmFirstSegmentTts).toHaveBeenCalledTimes(1);
      expect(mockedPrewarmFirstSegmentTts.mock.calls[0]?.[2]).toEqual({
        byokElevenLabsKey: 'byok-el-header',
        byokGeminiKey: 'byok-gem-header',
      });
    });

    it('forwards previousRunMemory and triggers prewarmSegmentTts when onFirstSegmentReady fires', async () => {
      const mockedPrewarmSegmentTts = vi.mocked(prewarmSegmentTts);
      mockedPrewarmSegmentTts.mockReset();

      let seenMemory: string | undefined;
      mockedGenerateNextTurn.mockImplementationOnce(
        async (
          _blueprint,
          _state,
          _input,
          _choice,
          _names,
          _roles,
          _accused,
          options
        ) => {
          seenMemory = options?.previousRunMemory;
          options?.onFirstSegmentReady?.({
            speaker: 'narrator',
            mood: 'eerie',
            deliveryNote: 'ช้า',
            text: 'ประโยคแรกมาแล้ว',
            spokenText: '[whispers] ประโยคแรกมาแล้ว',
            pauseMs: 400,
          });
          return {
            clockTime: '23:25',
            currentBeat: 2,
            tensionDelta: 5,
            segments: [
              {
                speaker: 'narrator',
                mood: 'eerie',
                deliveryNote: 'ช้า',
                text: 'ประโยคแรกมาแล้ว',
                spokenText: '[whispers] ประโยคแรกมาแล้ว',
                pauseMs: 400,
              },
            ],
            choices: [{ id: '1', label: 'ต่อ' }],
            ended: false,
            mode: 'demo',
          };
        }
      );

      const req = new Request('http://localhost/api/story/turn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [BYOK_GEMINI_HEADER]: 'byok-gem-stream',
          [BYOK_ELEVENLABS_HEADER]: 'byok-el-stream',
        },
        body: JSON.stringify({
          playerInput: 'เปิดประตู',
          previousRunMemory: 'จบ "หนีไม่ทัน" (พลาดท่า) — จุดสุดท้าย: โถงบันได',
          state: {
            storyId: DEFAULT_STORY_ID,
            clockTime: '23:20',
            currentBeat: 1,
            turnCount: 1,
            tension: 25,
            trust: { mint: 50, knight: 50 },
            cluesFound: [],
            history: [],
            ended: false,
          },
        }),
      });

      const res = await turnPost(req);
      expect(res.status).toBe(200);
      expect(seenMemory).toBe('จบ "หนีไม่ทัน" (พลาดท่า) — จุดสุดท้าย: โถงบันได');
      expect(mockedPrewarmSegmentTts).toHaveBeenCalledTimes(1);
      expect(mockedPrewarmSegmentTts.mock.calls[0]?.[1]?.text).toBe(
        'ประโยคแรกมาแล้ว'
      );
      expect(mockedPrewarmSegmentTts.mock.calls[0]?.[2]).toEqual({
        byokElevenLabsKey: 'byok-el-stream',
        byokGeminiKey: 'byok-gem-stream',
      });
    });

    it('streams SSE segment0 and turn events when Accept includes text/event-stream', async () => {
      const mockedPrewarmSegmentTts = vi.mocked(prewarmSegmentTts);
      mockedPrewarmSegmentTts.mockClear();

      const seg0 = {
        speaker: 'narrator' as const,
        mood: 'tense' as const,
        deliveryNote: 'whisper',
        text: 'เสียงแรกมาถึงก่อน',
        pauseMs: 250,
      };
      const fakeTurn = {
        clockTime: '23:12',
        currentBeat: 2,
        tensionDelta: 5,
        segments: [seg0],
        choices: [],
        ended: false,
        mode: 'demo' as const,
      };

      mockedGenerateNextTurn.mockImplementationOnce(
        async (_bp, _state, _input, _ci, _a, _b, _c, opts) => {
          opts?.onFirstSegmentReady?.(seg0);
          return fakeTurn;
        }
      );

      const req = new Request('http://localhost/api/story/turn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          storyId: DEFAULT_STORY_ID,
          playerInput: 'เดินเข้าไปดูใกล้ๆ',
          state: {
            storyId: DEFAULT_STORY_ID,
            clockTime: '23:10',
            currentBeat: 1,
            turnCount: 1,
            tension: 30,
            trust: { mint: 50, knight: 50 },
            cluesFound: [],
            history: [],
            ended: false,
          },
        }),
      });

      const res = await turnPost(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const bodyText = await res.text();
      expect(bodyText).toContain('event: segment0');
      expect(bodyText).toContain('เสียงแรกมาถึงก่อน');
      expect(bodyText).toContain('event: turn');
      expect(mockedPrewarmSegmentTts).toHaveBeenCalledTimes(1);
    });
  });

  describe('/api/voice/tts provider headers & BYOK', () => {
    it('propagates BYOK headers into AsyncLocalStorage for synthesizeSpeech', async () => {
      let seenEl: string | undefined;
      let seenGem: string | undefined;
      mockedSynthesizeSpeech.mockImplementationOnce(async () => {
        seenEl = getByokElevenLabsKey();
        seenGem = getByokGeminiKey();
        return {
          audioBase64: 'AAAA',
          mimeType: 'audio/mpeg',
          provider: 'elevenlabs',
        };
      });

      const req = new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [BYOK_ELEVENLABS_HEADER]: 'el-from-header',
          [BYOK_GEMINI_HEADER]: 'gem-from-header',
        },
        body: JSON.stringify({
          text: 'ทดสอบ BYOK header',
          speaker: 'mint',
          mood: 'calm',
        }),
      });
      const res = await ttsPost(req);
      expect(res.status).toBe(200);
      expect(seenEl).toBe('el-from-header');
      expect(seenGem).toBe('gem-from-header');
    });
    it('returns X-TTS-Provider and X-TTS-Fallback headers on synthesized and fallback responses', async () => {
      const { synthesizeSpeech } = await import('@/lib/ai/tts');
      const mockedSynth = vi.mocked(synthesizeSpeech);
      mockedSynth.mockResolvedValueOnce({
        audioBase64: 'AAAA',
        mimeType: 'audio/wav',
        provider: 'local',
      });

      const req = new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'ทดสอบเฮดเดอร์',
          speaker: 'narrator',
          mood: 'calm',
        }),
      });
      const res = await ttsPost(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-tts-provider')).toBe('local');
      expect(res.headers.get('x-tts-fallback')).toBe('false');

      mockedSynth.mockResolvedValueOnce(null);
      const req2 = new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'ทดสอบฟอลแบ็ก',
          speaker: 'narrator',
          mood: 'calm',
        }),
      });
      const res2 = await ttsPost(req2);
      expect(res2.status).toBe(200);
      expect(res2.headers.get('x-tts-provider')).toBe('browser');
      expect(res2.headers.get('x-tts-fallback')).toBe('true');
    });
  });
});
