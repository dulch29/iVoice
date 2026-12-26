import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGenerateContent,
  mockAfter,
  mockBlobGet,
  mockBlobPut,
  mockEdgeToStream,
} = vi.hoisted(() => ({
  mockGenerateContent: vi.fn(),
  mockAfter: vi.fn((cb: () => unknown) => {
    void cb();
  }),
  mockBlobGet: vi.fn(),
  mockBlobPut: vi.fn().mockResolvedValue({}),
  mockEdgeToStream: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: mockGenerateContent,
    };
  },
}));

vi.mock('next/server', () => ({
  after: mockAfter,
}));

vi.mock('@vercel/blob', () => ({
  BlobNotFoundError: class BlobNotFoundError extends Error {},
  get: mockBlobGet,
  put: mockBlobPut,
}));

vi.mock('msedge-tts', () => ({
  OUTPUT_FORMAT: {
    AUDIO_24KHZ_48KBITRATE_MONO_MP3: 'audio-24khz-48kbitrate-mono-mp3',
  },
  MsEdgeTTS: class MockMsEdgeTTS {
    async setMetadata() {}
    toStream(text: string, prosody: { rate: string; pitch: string }) {
      return mockEdgeToStream(text, prosody);
    }
    close() {}
  },
}));

import {
  getElevenLabsPoolHealth,
  resetElevenLabsKeysForTests,
} from '../elevenlabs-keys';
import { getOrderedGeminiKeys, resetGeminiKeysForTests } from '../gemini-keys';
import {
  getStaticTtsCacheKey,
  prewarmFirstSegmentTts,
  prewarmStaticClip,
  resetTtsStateForTests,
  synthesizeSpeech,
} from '../tts';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import type { DirectorTurnResponse } from '@/stories/types';
import {
  getCachedTtsAudio,
  resetTtsCacheForTests,
  storeCachedTtsAudio,
} from '../tts-cache';

function makeAudioResponse(bytes = [1, 2, 3, 4], contentType = 'audio/mpeg') {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { 'content-type': contentType },
  });
}

describe('tts.ts & tts-cache.ts (100% mocked)', () => {
  const originalEnv = { ...process.env };
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_API_KEYS;
    delete process.env.ELEVENLABS_MODEL_ID;
    delete process.env.ELEVENLABS_VOICE_NARRATOR;
    delete process.env.ELEVENLABS_VOICE_MINT;
    delete process.env.ELEVENLABS_VOICE_KNIGHT;
    delete process.env.ELEVENLABS_VOICE_TAPE;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.OPENAI_API_KEY;
    delete process.env.AZURE_SPEECH_KEY;
    delete process.env.AZURE_SPEECH_REGION;
    delete process.env.IVOICE_TTS_ROUTING;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    process.env.IVOICE_TTS_BLOB_CACHE = 'false';

    vi.clearAllMocks();
    resetTtsStateForTests();
    resetTtsCacheForTests();
    resetGeminiKeysForTests();
    resetElevenLabsKeysForTests();

    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    process.env = { ...originalEnv };
  });

  describe('ElevenLabs synthesis', () => {
    it('sends language_code, apply_text_normalization, previous_text/next_text, and nuanced mood stability', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-test-key';
      process.env.ELEVENLABS_MODEL_ID = 'eleven_v4';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse());

      const res = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'whisper',
        deliveryNote: 'กระซิบเบาๆ',
        text: 'อย่าเพิ่งกลับ...',
        spokenText: '[whispers] อย่าเพิ่งกลับ...',
        previousText: 'เมื่อกี้เสียงอะไร',
        nextText: 'มีคนอยู่ข้างนอก',
      });

      expect(res?.provider).toBe('elevenlabs');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      // mint must use a distinct Free premade female voice (not Sarah/EXAVITQu4vr4xnSDxMaL)
      expect(url).toContain('https://api.elevenlabs.io/v1/text-to-speech/');
      expect(url).not.toContain('EXAVITQu4vr4xnSDxMaL');

      const body = JSON.parse(String(init.body));
      expect(body.language_code).toBe('th');
      expect(body.apply_text_normalization).toBe('on');
      expect(body.previous_text).toBe('เมื่อกี้เสียงอะไร');
      expect(body.next_text).toBe('มีคนอยู่ข้างนอก');
      expect(body.text).toContain('[whispers]');
      expect(body.text).toContain('อย่าเพิ่งกลับ...');
      expect(body.voice_settings.stability).toBe(0.48);
    });

    it('omits style and speed for eleven_v4 and eleven_v4_turbo models', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-test-key';
      process.env.ELEVENLABS_MODEL_ID = 'eleven_v4_turbo';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse());

      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'panic',
        deliveryNote: 'ตื่นตระหนก',
        text: 'ไฟดับแล้ว',
      });

      const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      const body = JSON.parse(String(init.body));
      expect(body.model_id).toBe('eleven_v4_turbo');
      expect(body.voice_settings.stability).toBe(0.42);
      expect(body.voice_settings.style).toBeUndefined();
      expect(body.voice_settings.speed).toBeUndefined();
    });

    it('cools down key immediately on HTTP 402 quota exhaustion without wasting an extra retry on the same key', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-quota-exhausted';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      // 1st call: ElevenLabs 402 quota_exceeded; fallback providers fail or gTTS succeeds
      fetchSpy.mockImplementation(async (input: string | URL | Request) => {
        const u = String(input);
        if (u.includes('api.elevenlabs.io')) {
          return new Response(
            JSON.stringify({ detail: { status: 'quota_exceeded' } }),
            { status: 402 }
          );
        }
        return makeAudioResponse([9, 9, 9], 'audio/mpeg');
      });
      mockEdgeToStream.mockImplementation(() => {
        throw new Error('edge_unavailable');
      });

      const res = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'tense',
        deliveryNote: 'ตึงเครียด',
        text: 'ทดสอบโควต้าหมด',
      });

      expect(res?.provider).toBe('gtts');
      const elCalls = fetchSpy.mock.calls.filter((call: unknown[]) =>
        String(call[0]).includes('api.elevenlabs.io')
      );
      // MUST NOT retry the same exhausted key!
      expect(elCalls).toHaveLength(1);
    });

    it('does NOT immediately retry the same cooled-down key on HTTP 429 when only 1 key exists', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-single-429';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      fetchSpy.mockImplementation(async (input: string | URL | Request) => {
        const u = String(input);
        if (u.includes('api.elevenlabs.io')) {
          return new Response('rate limited', { status: 429 });
        }
        return makeAudioResponse([5, 6], 'audio/mpeg');
      });
      mockEdgeToStream.mockImplementation(() => {
        throw new Error('edge_unavailable');
      });

      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'tape',
        mood: 'whisper',
        deliveryNote: 'กระซิบ',
        text: 'ทดสอบลิมิต',
      });

      const elCalls = fetchSpy.mock.calls.filter((call: unknown[]) =>
        String(call[0]).includes('api.elevenlabs.io')
      );
      expect(elCalls).toHaveLength(1);
    });
  });

  describe('voice-actor consistency in balanced routing', () => {
    it('routes narrator consistently across calm and whisper moods without swapping providers', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-key';
      process.env.GEMINI_API_KEY = 'gem-key';
      process.env.IVOICE_TTS_ROUTING = 'balanced';

      const pcm = Buffer.alloc(16, 1).toString('base64');
      mockGenerateContent.mockResolvedValue({
        candidates: [
          {
            content: {
              parts: [{ inlineData: { data: pcm, mimeType: 'audio/pcm' } }],
            },
          },
        ],
      });
      fetchSpy.mockResolvedValue(makeAudioResponse());

      const rCalm = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'calm',
        deliveryNote: 'นิ่ง',
        text: 'บรรทัดแรก',
      });
      const rWhisper = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'whisper',
        deliveryNote: 'กระซิบ',
        text: 'บรรทัดสอง',
      });

      expect(rCalm?.provider).toBe('gemini');
      expect(rWhisper?.provider).toBe('gemini');
    });

    it('prioritizes ElevenLabs for ward-zero innerVoiceMode narrator lines so voice matches consistently', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-key';
      process.env.GEMINI_API_KEY = 'gem-key';
      process.env.IVOICE_TTS_ROUTING = 'balanced';
      fetchSpy.mockResolvedValue(makeAudioResponse());

      const rWard = await synthesizeSpeech({
        storyId: 'ward-zero',
        speaker: 'narrator',
        mood: 'whisper',
        deliveryNote: 'กระซิบ',
        text: 'ข้างผนังมีขวานดับเพลิงแขวนอยู่',
      });

      expect(rWard?.provider).toBe('elevenlabs');
      expect(mockGenerateContent).not.toHaveBeenCalled();
    });
  });

  describe('Gemini TTS improvements', () => {
    it('preserves ... pauses in Gemini prompt and incorporates spokenText cues into deliveryNote', async () => {
      process.env.GEMINI_API_KEY = 'gem-key';
      const pcm = Buffer.alloc(16, 1).toString('base64');
      mockGenerateContent.mockResolvedValueOnce({
        candidates: [
          {
            content: {
              parts: [{ inlineData: { data: pcm, mimeType: 'audio/pcm' } }],
            },
          },
        ],
      });

      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'whisper',
        deliveryNote: 'พูดช้าๆ',
        text: 'อย่าเพิ่งกลับ... มีคนอยู่ในห้องนี้',
        spokenText: '[whispers] [nervous] อย่าเพิ่งกลับ... มีคนอยู่ในห้องนี้',
      });

      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
      const arg = mockGenerateContent.mock.calls[0][0];
      expect(arg.contents).toContain('อย่าเพิ่งกลับ...');
      expect(arg.contents).toMatch(/whispers|กระซิบ/);
    });

    it('uses a separate geminiTtsKeyCooldowns map without polluting the shared LLM key pool', async () => {
      process.env.GEMINI_API_KEYS = 'gem-1,gem-2';
      const err429 = Object.assign(new Error('429 RESOURCE_EXHAUSTED'), {
        status: 429,
      });
      mockGenerateContent.mockRejectedValue(err429);
      mockEdgeToStream.mockImplementation(() => {
        throw new Error('edge_down');
      });
      fetchSpy.mockResolvedValue(makeAudioResponse([1, 2], 'audio/mpeg'));

      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'calm',
        deliveryNote: 'นิ่ง',
        text: 'ทดสอบแยกคูลดาวน์',
      });

      // Shared LLM key pool must NOT be cooled down by Gemini TTS 429s
      const orderedLlmKeys = getOrderedGeminiKeys();
      expect(orderedLlmKeys).toHaveLength(2);
      expect(orderedLlmKeys).toContain('gem-1');
      expect(orderedLlmKeys).toContain('gem-2');
    });
  });

  describe('Azure SSML, gTTS hardening, singleflight, and telemetry', () => {
    it('sends pitch="+0Hz" (leading plus) in Azure SSML for calm female lines', async () => {
      process.env.AZURE_SPEECH_KEY = 'az-key';
      process.env.AZURE_SPEECH_REGION = 'southeastasia';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([7, 8], 'audio/mpeg'));

      const res = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'calm',
        deliveryNote: 'ปกติ',
        text: 'สวัสดีค่ะ',
      });

      expect(res?.provider).toBe('azure');
      const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      expect(String(init.body)).toContain('pitch="+0Hz"');
      expect(String(init.body)).not.toContain('pitch="0Hz"');
    });

    it('rejects gTTS HTML CAPTCHA responses and passes an AbortSignal', async () => {
      mockEdgeToStream.mockImplementation(() => {
        throw new Error('edge_down');
      });
      fetchSpy.mockResolvedValueOnce(
        new Response('<html>CAPTCHA</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      );

      const res = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'calm',
        deliveryNote: 'นิ่ง',
        text: 'ทดสอบแคปช่า',
      });

      expect(res).toBeNull();
      const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      expect(init.signal).toBeDefined();
    });

    it('deduplicates 4 concurrent identical requests with singleflight (only 1 provider call)', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-sf-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';

      let resolveFetch!: (res: Response) => void;
      fetchSpy.mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          })
      );

      const req = {
        storyId: 'clubroom-404',
        speaker: 'mint' as const,
        mood: 'tense' as const,
        deliveryNote: 'รีบ',
        text: 'เสียงอะไรน่ะ',
      };

      const promises = [
        synthesizeSpeech(req),
        synthesizeSpeech(req),
        synthesizeSpeech(req),
        synthesizeSpeech(req),
      ];

      // Allow microtasks to kick off the single fetch
      await new Promise((r) => setTimeout(r, 10));
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      resolveFetch(makeAudioResponse([42, 43, 44], 'audio/mpeg'));
      const results = await Promise.all(promises);
      expect(results).toHaveLength(4);
      for (const r of results) {
        expect(r?.provider).toBe('elevenlabs');
        expect(r?.audioBase64).toBe(Buffer.from([42, 43, 44]).toString('base64'));
      }
    });

    it('records all failed provider reasons in telemetry instead of overwriting with missing_openai_key', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-fail';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

      fetchSpy.mockImplementation(async (input: string | URL | Request) => {
        if (String(input).includes('api.elevenlabs.io')) {
          return new Response('quota', { status: 402 });
        }
        return makeAudioResponse([1, 2, 3], 'audio/mpeg');
      });
      mockEdgeToStream.mockImplementation(() => {
        throw new Error('edge_down');
      });

      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'tense',
        deliveryNote: 'ตึงเครียด',
        text: 'ทดสอบบันทึกเหตุผล',
      });

      const logged = infoSpy.mock.calls
        .map((c) => String(c[0]))
        .find((s) => s.includes('tts.synthesize'));
      expect(logged).toBeDefined();
      const payload = JSON.parse(logged!);
      expect(payload.fallbackReason).toContain('elevenlabs_http_402');
      expect(payload.fallbackReason).toContain('edge_exception');
      infoSpy.mockRestore();
    });
  });

  describe('tts-cache.ts', () => {
    it('never permanently caches gtts in Blob and uses after() for Blob persistence', () => {
      process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_token';
      delete process.env.IVOICE_TTS_BLOB_CACHE;

      storeCachedTtsAudio('key-gtts', {
        audioBase64: 'AAAA',
        mimeType: 'audio/mpeg',
        provider: 'gtts',
      });
      expect(mockBlobPut).not.toHaveBeenCalled();

      storeCachedTtsAudio('key-el', {
        audioBase64: 'BBBB',
        mimeType: 'audio/mpeg',
        provider: 'elevenlabs',
      });
      expect(mockAfter).toHaveBeenCalled();
      expect(mockBlobPut).toHaveBeenCalledTimes(1);
    });

    it('does not overwrite a cached higher-tier RAM entry with gtts', async () => {
      storeCachedTtsAudio('key-tier', {
        audioBase64: 'HIGH_QUALITY',
        mimeType: 'audio/mpeg',
        provider: 'elevenlabs',
      });
      storeCachedTtsAudio('key-tier', {
        audioBase64: 'LOW_QUALITY',
        mimeType: 'audio/mpeg',
        provider: 'gtts',
      });

      const cached = await getCachedTtsAudio('key-tier');
      expect(cached?.result.provider).toBe('elevenlabs');
      expect(cached?.result.audioBase64).toBe('HIGH_QUALITY');
    });

    it('separates cache entries by deliveryNote and storyId', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-cache-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      fetchSpy
        .mockResolvedValueOnce(makeAudioResponse([1], 'audio/mpeg'))
        .mockResolvedValueOnce(makeAudioResponse([2], 'audio/mpeg'));

      const r1 = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'tense',
        deliveryNote: 'พูดช้าๆ',
        text: 'ข้อความเดียวกัน',
      });
      const r2 = await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'tense',
        deliveryNote: 'ตะโกนตกใจ',
        text: 'ข้อความเดียวกัน',
      });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(r1?.audioBase64).not.toBe(r2?.audioBase64);
    });
  });

  describe('eleven_v3 request stitching guard & Local F5-TTS-Thai adapter', () => {
    it('omits previous_text and next_text on eleven_v3 but includes them on eleven_v4', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-v3-stitch-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      process.env.ELEVENLABS_MODEL_ID = 'eleven_v3';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([1, 2, 3], 'audio/mpeg'));

      await synthesizeSpeech({
        storyId: 'apartment-904',
        speaker: 'mint',
        mood: 'tense',
        deliveryNote: 'กังวล',
        text: 'ทดสอบรุ่นสาม',
        previousText: 'ประโยคก่อนหน้า',
        nextText: 'ประโยคถัดไป',
      });

      const v3Body = JSON.parse(
        String((fetchSpy.mock.calls[0]?.[1] as RequestInit)?.body ?? '{}')
      ) as Record<string, unknown>;
      expect(v3Body.previous_text).toBeUndefined();
      expect(v3Body.next_text).toBeUndefined();

      process.env.ELEVENLABS_MODEL_ID = 'eleven_v4';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([4, 5, 6], 'audio/mpeg'));

      await synthesizeSpeech({
        storyId: 'apartment-904',
        speaker: 'mint',
        mood: 'tense',
        deliveryNote: 'กังวล',
        text: 'ทดสอบรุ่นสี่',
        previousText: 'ประโยคก่อนหน้า',
        nextText: 'ประโยคถัดไป',
      });

      const v4Body = JSON.parse(
        String((fetchSpy.mock.calls[1]?.[1] as RequestInit)?.body ?? '{}')
      ) as Record<string, unknown>;
      expect(v4Body.previous_text).toBe('ประโยคก่อนหน้า');
      expect(v4Body.next_text).toBe('ประโยคถัดไป');
    });

    it('prioritizes IVOICE_LOCAL_TTS_URL, parses binary audio/wav, and falls back cleanly when offline', async () => {
      process.env.IVOICE_LOCAL_TTS_URL = 'http://127.0.0.1:8008';
      process.env.ELEVENLABS_API_KEY = 'el-fallback-key';

      fetchSpy.mockResolvedValueOnce(
        makeAudioResponse([82, 73, 70, 70], 'audio/wav')
      );

      const localRes = await synthesizeSpeech({
        storyId: 'apartment-904',
        speaker: 'narrator',
        mood: 'eerie',
        deliveryNote: 'เสียงต่ำ',
        text: 'ทดสอบเสียงโลคัล',
      });

      expect(localRes?.provider).toBe('local');
      expect(localRes?.mimeType).toBe('audio/wav');
      expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
        'http://127.0.0.1:8008/synthesize'
      );

      // Now simulate local server offline -> falls back to ElevenLabs without crashing
      fetchSpy
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValueOnce(makeAudioResponse([9, 8, 7], 'audio/mpeg'));

      const fallbackRes = await synthesizeSpeech({
        storyId: 'apartment-904',
        speaker: 'mint',
        mood: 'whisper',
        deliveryNote: 'กระซิบ',
        text: 'ทดสอบตกไปคลาวด์',
      });

      expect(fallbackRes?.provider).toBe('elevenlabs');
      delete process.env.IVOICE_LOCAL_TTS_URL;
    });
  });

  describe('eleven_v3 acting tags vs non-v3 stripping & Paimon companion delivery', () => {
    it('preserves expressive acting tags on eleven_v3 and strips them on non-v3 ElevenLabs models', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-v3-tags-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      process.env.ELEVENLABS_MODEL_ID = 'eleven_v3';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([1, 2, 3], 'audio/mpeg'));

      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'panic',
        deliveryNote: 'ตื่นตระหนก',
        text: 'ไฟดับแล้ว ระวังข้างหลัง!',
        spokenText:
          '[gasps] [panicked] ไฟดับแล้ว... [whispers] ระวังข้างหลัง! [sighs] [laughs]',
      });

      const v3Body = JSON.parse(
        String((fetchSpy.mock.calls[0]?.[1] as RequestInit)?.body ?? '{}')
      ) as { text: string };
      expect(v3Body.text).toContain('[gasps]');
      expect(v3Body.text).toContain('[panicked]');
      expect(v3Body.text).toContain('[whispers]');
      expect(v3Body.text).toContain('[sighs]');
      expect(v3Body.text).toContain('[laughs]');
      expect(v3Body.text).toContain('...');

      // Non-v3 ElevenLabs model (eleven_multilingual_v2) must strip [tags]
      process.env.ELEVENLABS_MODEL_ID = 'eleven_multilingual_v2';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([4, 5, 6], 'audio/mpeg'));

      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'mint',
        mood: 'panic',
        deliveryNote: 'ตื่นตระหนก',
        text: 'ไฟดับแล้ว ระวังข้างหลัง! อีกบรรทัด',
        spokenText:
          '[gasps] [panicked] ไฟดับแล้ว... [whispers] ระวังข้างหลัง! อีกบรรทัด',
      });

      const v2Body = JSON.parse(
        String((fetchSpy.mock.calls[1]?.[1] as RequestInit)?.body ?? '{}')
      ) as { text: string };
      expect(v2Body.text).not.toMatch(/\[[^\]]+\]/);
      expect(v2Body.text).toContain('ไฟดับแล้ว...');
    });

    it('strips bracketed acting tags for non-v3 providers (OpenAI, Azure, Edge, gTTS)', async () => {
      // OpenAI
      process.env.OPENAI_API_KEY = 'oa-key';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([1, 2], 'audio/mpeg'));
      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'กดต่ำ',
        text: '[whispers] [panicked] อย่าหันกลับไป',
        spokenText: '[whispers] [panicked] อย่าหันกลับไป',
      });
      const oaBody = JSON.parse(
        String((fetchSpy.mock.calls[0]?.[1] as RequestInit)?.body ?? '{}')
      ) as { input: string };
      expect(oaBody.input).not.toMatch(/\[[^\]]+\]/);
      expect(oaBody.input).toContain('อย่าหันกลับไป');

      // Azure
      delete process.env.OPENAI_API_KEY;
      process.env.AZURE_SPEECH_KEY = 'az-key';
      process.env.AZURE_SPEECH_REGION = 'southeastasia';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([3, 4], 'audio/mpeg'));
      await synthesizeSpeech({
        storyId: 'clubroom-404',
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'กดต่ำ',
        text: '[gasps] [nervous] เสียงมาจากหน้าประตู',
      });
      const azBody = String(
        (fetchSpy.mock.calls[1]?.[1] as RequestInit)?.body ?? ''
      );
      expect(azBody).not.toMatch(/\[[^\]]+\]/);
      expect(azBody).toContain('เสียงมาจากหน้าประตู');
    });

    it('gives Paimon (companion narrator) expressive voice, lower stability, higher style on eleven_v3, and lively Azure prosody', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-paimon-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      process.env.ELEVENLABS_MODEL_ID = 'eleven_v3';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([7, 8, 9], 'audio/mpeg'));

      const res = await synthesizeSpeech({
        storyId: 'rubber-plantation',
        speaker: 'narrator',
        mood: 'calm',
        deliveryNote: 'ใส ร่าเริง ปากไว',
        text: 'ไพม่อนบินไปดูมาแล้วนะ!',
        spokenText: '[excited] ไพม่อนบินไปดูมาแล้วนะ!',
      });

      expect(res?.provider).toBe('elevenlabs');
      const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      // Must use expressive Jessica voice, NOT soft/eerie Sarah (EXAVITQu4vr4xnSDxMaL)
      expect(url).toContain('cgSgspJ2msm6clMCkdW9');
      expect(url).not.toContain('EXAVITQu4vr4xnSDxMaL');

      const body = JSON.parse(String(init.body)) as {
        text: string;
        voice_settings: { stability: number; style: number };
      };
      expect(body.text).toContain('[excited]');
      // Much more expressive than flat horror narrator (calm: stability 0.55, style 0.25)
      expect(body.voice_settings.stability).toBeLessThan(0.45);
      expect(body.voice_settings.style).toBeGreaterThanOrEqual(0.55);

      // Azure fallback prosody for Paimon must be lively (+rate, +pitch) rather than gloomy/flat
      delete process.env.ELEVENLABS_API_KEY;
      process.env.AZURE_SPEECH_KEY = 'az-paimon';
      process.env.AZURE_SPEECH_REGION = 'southeastasia';
      fetchSpy.mockResolvedValueOnce(makeAudioResponse([9, 10], 'audio/mpeg'));

      const azRes = await synthesizeSpeech({
        storyId: 'rubber-plantation',
        speaker: 'narrator',
        mood: 'calm',
        deliveryNote: 'ใส ร่าเริง ปากไว',
        text: 'ไพม่อนหิวแล้วนะ!',
      });
      expect(azRes?.provider).toBe('azure');
      const azSsml = String(
        (fetchSpy.mock.calls[1]?.[1] as RequestInit)?.body ?? ''
      );
      expect(azSsml).toContain('rate="+5%"');
      expect(azSsml).toContain('pitch="+5Hz"');
    });
  });

  describe('prewarmFirstSegmentTts & BYOK TTS override', () => {
    function makeTurn(overrides?: Partial<DirectorTurnResponse>): DirectorTurnResponse {
      return {
        clockTime: '23:25',
        currentBeat: 2,
        tensionDelta: 5,
        segments: [
          {
            speaker: 'mint',
            mood: 'whisper',
            deliveryNote: 'กระซิบเบาๆ',
            text: 'เสียงประตูเปิดอีกแล้ว...',
            spokenText: '[whispers] เสียงประตูเปิดอีกแล้ว...',
            pauseMs: 300,
          },
        ],
        choices: [{ id: '1', label: 'ไปดู' }],
        ended: false,
        mode: 'gemini',
        ...overrides,
      };
    }

    it('shares one ElevenLabs fetch between prewarmFirstSegmentTts and an immediate synthesizeSpeech call', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-prewarm-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';

      let resolveFetch!: (res: Response) => void;
      fetchSpy.mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          })
      );

      const turn = makeTurn();
      prewarmFirstSegmentTts(CLUBROOM_404_BLUEPRINT, turn);

      // Client immediately requests TTS for segment 0 while prewarm is still in-flight
      const clientPromise = synthesizeSpeech({
        storyId: CLUBROOM_404_BLUEPRINT.id,
        speaker: 'mint',
        mood: 'whisper',
        deliveryNote: 'กระซิบเบาๆ',
        text: 'เสียงประตูเปิดอีกแล้ว...',
        spokenText: '[whispers] เสียงประตูเปิดอีกแล้ว...',
        voiceName: CLUBROOM_404_BLUEPRINT.cast.mint.voiceName,
        gender: CLUBROOM_404_BLUEPRINT.cast.mint.gender,
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      resolveFetch(makeAudioResponse([11, 22, 33], 'audio/mpeg'));
      const res = await clientPromise;
      expect(res?.provider).toBe('elevenlabs');
      expect(res?.audioBase64).toBe(Buffer.from([11, 22, 33]).toString('base64'));
    });

    it('skips prewarm when segment 0 has static audioUrl or when no server/BYOK provider is configured', async () => {
      const turnWithStatic = makeTurn({
        segments: [
          {
            speaker: 'mint',
            mood: 'calm',
            deliveryNote: 'ปกติ',
            text: 'มีไฟล์เสียงแล้ว',
            audioUrl: '/audio/static.mp3',
            pauseMs: 300,
          },
        ],
      });

      process.env.ELEVENLABS_API_KEY = 'el-key';
      prewarmFirstSegmentTts(CLUBROOM_404_BLUEPRINT, turnWithStatic);
      await new Promise((r) => setTimeout(r, 10));
      expect(fetchSpy).not.toHaveBeenCalled();

      // No server keys and no BYOK keys -> must not fire
      delete process.env.ELEVENLABS_API_KEY;
      prewarmFirstSegmentTts(CLUBROOM_404_BLUEPRINT, makeTurn());
      await new Promise((r) => setTimeout(r, 10));
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('never throws from prewarmFirstSegmentTts even when synthesis fetch rejects', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-err-key';
      fetchSpy.mockRejectedValue(new Error('network_boom'));
      mockEdgeToStream.mockImplementation(() => {
        throw new Error('edge_down');
      });

      expect(() =>
        prewarmFirstSegmentTts(CLUBROOM_404_BLUEPRINT, makeTurn())
      ).not.toThrow();
      await new Promise((r) => setTimeout(r, 20));
    });

    it('tries BYOK ElevenLabs key first and never cools down BYOK key in shared server pool', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-server-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';

      const seenKeys: string[] = [];
      fetchSpy.mockImplementation(async (_input: string | URL | Request, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string> | undefined;
        const usedKey = headers?.['xi-api-key'] ?? '';
        seenKeys.push(usedKey);
        if (usedKey === 'el-byok-key') {
          return new Response('rate limited', { status: 429 });
        }
        return makeAudioResponse([7, 7, 7], 'audio/mpeg');
      });

      const res = await synthesizeSpeech(
        {
          storyId: 'clubroom-404',
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'เร่ง',
          text: 'ทดสอบ BYOK',
        },
        { byokElevenLabsKey: 'el-byok-key' }
      );

      expect(res?.provider).toBe('elevenlabs');
      expect(seenKeys).toEqual(['el-byok-key', 'el-server-key']);
      expect(getElevenLabsPoolHealth()).toEqual({
        total: 1,
        ready: 1,
        coolingDown: 0,
      });
    });

    it('routes VOICESTUDIO_BASE_URL to /v1/audio/speech with Thai language, Paimon voice, and falls back when offline', async () => {
      process.env.VOICESTUDIO_BASE_URL = 'https://demo-tts.trycloudflare.com';
      process.env.VOICESTUDIO_API_KEY = 'vs-secret';
      process.env.VOICESTUDIO_MODEL = 'voxcpm2';
      process.env.VOICESTUDIO_VOICE_PAIMON = 'paimon_clone_01';

      let capturedUrl = '';
      let capturedHeaders: Record<string, string> | undefined;
      let capturedBody: Record<string, unknown> | undefined;

      fetchSpy.mockImplementationOnce(async (input: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedHeaders = init?.headers as Record<string, string> | undefined;
        capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return makeAudioResponse([82, 73, 70, 70], 'audio/wav');
      });

      const res = await synthesizeSpeech({
        storyId: 'rubber-plantation',
        speaker: 'narrator',
        mood: 'panic',
        deliveryNote: 'ไพม่อนตกใจรีบเตือน',
        text: 'เฮ้ย ระวังเรือคว่ำ!',
        spokenText: '[gasps] เฮ้ย ระวังเรือคว่ำ!',
      });

      expect(res?.provider).toBe('local');
      expect(res?.mimeType).toBe('audio/wav');
      expect(capturedUrl).toBe('https://demo-tts.trycloudflare.com/v1/audio/speech');
      expect(capturedHeaders?.Authorization).toBe('Bearer vs-secret');
      expect(capturedBody?.model).toBe('voxcpm2');
      expect(capturedBody?.voice).toBe('paimon_clone_01');
      expect(capturedBody?.speaker).toBe('narrator');
      expect(capturedBody?.mood).toBe('panic');
      expect(capturedBody?.language).toBe('th');
      expect(capturedBody?.response_format).toBe('wav');
      // Strips [gasps] and passes mood + deliveryNote as instructions
      expect(capturedBody?.input).toBe('เฮ้ย ระวังเรือคว่ำ!');
      expect(typeof capturedBody?.instructions).toBe('string');

      // Cleanup env for subsequent tests
      delete process.env.VOICESTUDIO_BASE_URL;
      delete process.env.VOICESTUDIO_API_KEY;
      delete process.env.VOICESTUDIO_MODEL;
      delete process.env.VOICESTUDIO_VOICE_PAIMON;
    });

    it('keeps ElevenLabs #1 and uses VOICESTUDIO_BASE_URL (Modal) only on fallback when VOICESTUDIO_PRIORITY=fallback', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-primary-key';
      process.env.VOICESTUDIO_BASE_URL = 'https://ivoice-omnivoice.modal.run';
      process.env.VOICESTUDIO_PRIORITY = 'fallback';
      process.env.VOICESTUDIO_MODEL = 'omnivoice';

      try {
        // Case 1: ElevenLabs succeeds -> Modal must NOT be called (zero GPU cost)
        const calledUrls1: string[] = [];
        fetchSpy.mockImplementation(async (input: string | URL | Request) => {
          const url = String(input);
          calledUrls1.push(url);
          return makeAudioResponse([10, 20, 30], 'audio/mpeg');
        });

        const res1 = await synthesizeSpeech({
          storyId: 'rubber-plantation',
          speaker: 'narrator',
          mood: 'calm',
          deliveryNote: 'ไพม่อนเล่าสบายๆ',
          text: 'ทางนี้ดูเงียบดีนะ',
        });

        expect(res1?.provider).toBe('elevenlabs');
        expect(calledUrls1.some((u) => u.includes('api.elevenlabs.io'))).toBe(true);
        expect(calledUrls1.some((u) => u.includes('modal.run'))).toBe(false);

        // Case 2: ElevenLabs hits 402 quota -> wakes Modal/VoiceStudio immediately before Gemini/Edge
        const calledUrls2: string[] = [];
        fetchSpy.mockImplementation(async (input: string | URL | Request) => {
          const url = String(input);
          calledUrls2.push(url);
          if (url.includes('api.elevenlabs.io')) {
            return new Response('quota exceeded', { status: 402 });
          }
          if (url.includes('modal.run')) {
            return makeAudioResponse([82, 73, 70, 70], 'audio/wav');
          }
          return makeAudioResponse([1, 2], 'audio/mpeg');
        });

        const res2 = await synthesizeSpeech({
          storyId: 'rubber-plantation',
          speaker: 'narrator',
          mood: 'panic',
          deliveryNote: 'ไพม่อนตกใจ',
          text: 'เฮ้ย ประตูปิดเอง!',
        });

        expect(res2?.provider).toBe('local');
        expect(res2?.mimeType).toBe('audio/wav');
        expect(calledUrls2[0]).toContain('api.elevenlabs.io');
        expect(calledUrls2[1]).toBe('https://ivoice-omnivoice.modal.run/v1/audio/speech');
      } finally {
        delete process.env.ELEVENLABS_API_KEY;
        delete process.env.VOICESTUDIO_BASE_URL;
        delete process.env.VOICESTUDIO_PRIORITY;
        delete process.env.VOICESTUDIO_MODEL;
      }
    });
  });

  describe('Theme-matched voice acting', () => {
    it('uses high-energy ElevenLabs stability/style for chaos-meme without affecting horror defaults', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-theme-key';
      process.env.IVOICE_TTS_ROUTING = 'elevenlabs_first';
      delete process.env.ELEVENLABS_MODEL_ID;

      let chaosBody: Record<string, unknown> = {};
      fetchSpy.mockImplementationOnce(async (_url: string | URL | Request, init?: RequestInit) => {
        chaosBody = JSON.parse(String(init?.body ?? '{}'));
        return makeAudioResponse([1, 2], 'audio/mpeg');
      });

      const res = await synthesizeSpeech({
        storyId: 'custom-chaos-1',
        theme: 'chaos-meme',
        speaker: 'mint',
        mood: 'calm',
        deliveryNote: 'พากย์ฮาๆ บ้าพลัง',
        text: 'ลุงหมูปิ้งเปิดอัลติแล้ว!',
        spokenText: '[laughs] ลุงหมูปิ้งเปิดอัลติแล้ว!',
      });

      expect(res?.provider).toBe('elevenlabs');
      const settings = chaosBody.voice_settings as Record<string, number>;
      expect(settings.stability).toBeLessThanOrEqual(0.3);
      expect(settings.style).toBeGreaterThanOrEqual(0.8);
    });

    it('uses non-horror comedic instructions on OpenAI TTS for chaos-meme', async () => {
      process.env.OPENAI_API_KEY = 'oa-theme-key';
      process.env.IVOICE_TTS_ROUTING = 'cloud_only';

      let openAiBody: Record<string, unknown> = {};
      fetchSpy.mockImplementationOnce(async (_url: string | URL | Request, init?: RequestInit) => {
        openAiBody = JSON.parse(String(init?.body ?? '{}'));
        return makeAudioResponse([3, 4], 'audio/mpeg');
      });

      const res = await synthesizeSpeech({
        storyId: 'custom-chaos-2',
        theme: 'chaos-meme',
        speaker: 'narrator',
        mood: 'panic',
        deliveryNote: 'ตกใจแบบตลก',
        text: 'รถเข็นหมูปิ้งลอยขึ้นฟ้าแล้ว!',
      });

      expect(res?.provider).toBe('openai');
      const instructions = String(openAiBody.instructions ?? '');
      expect(instructions).toContain('comedy');
      expect(instructions).not.toContain('terrified');
    });
  });

  describe('static clip pre-cache & free-first routing', () => {
    it('generates deterministic static cache keys for zone enter, countdown, and NPC greetings', () => {
      const k1 = getStaticTtsCacheKey({
        kind: 'zone_enter',
        storyId: 'signal-lockdown',
        targetId: 'gate_a',
        speaker: 'narrator',
        text: 'คุณมาถึงประตูเมืองแล้ว',
      });
      const k2 = getStaticTtsCacheKey({
        kind: 'zone_enter',
        storyId: 'signal-lockdown',
        targetId: 'gate_a',
        speaker: 'narrator',
        text: '  คุณมาถึงประตูเมืองแล้ว  ',
      });
      const k3 = getStaticTtsCacheKey({
        kind: 'npc_greeting',
        storyId: 'signal-lockdown',
        targetId: 'npc_trader',
        speaker: 'mint',
        text: 'มีของมาแลกไหม',
      });

      expect(k1).toBe(k2);
      expect(k1).toContain('static:v1:zone_enter:signal-lockdown:gate_a:narrator:');
      expect(k3).not.toBe(k1);
    });

    it('routes preferFreeTts clips to Edge/free pipeline without burning ElevenLabs when no BYOK key is set', async () => {
      process.env.ELEVENLABS_API_KEY = 'el-server-key';
      process.env.GEMINI_API_KEY = 'gem-server-key';
      mockEdgeToStream.mockImplementationOnce(() => ({
        audioStream: Readable.from([Buffer.from([1, 2, 3, 4])]),
      }));

      const staticCacheKey = getStaticTtsCacheKey({
        kind: 'clash_countdown',
        storyId: 'signal-lockdown',
        targetId: 'default',
        text: 'เหลือเวลาสิบห้าวินาที!',
      });

      const res = await synthesizeSpeech({
        storyId: 'signal-lockdown',
        speaker: 'narrator',
        mood: 'panic',
        deliveryNote: 'เร่งด่วน',
        text: 'เหลือเวลาสิบห้าวินาที!',
        staticCacheKey,
        preferFreeTts: true,
      });

      expect(res?.provider).toBe('edge');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockGenerateContent).not.toHaveBeenCalled();

      // Returning key from prewarmStaticClip works safely even without local/BYOK keys
      const returnedKey = prewarmStaticClip({
        kind: 'npc_greeting',
        storyId: 'signal-lockdown',
        targetId: 'npc_1',
        text: 'สวัสดีนักเดินทาง',
      });
      expect(returnedKey).toContain('static:v1:npc_greeting:signal-lockdown:npc_1:narrator:');
    });
  });
});
