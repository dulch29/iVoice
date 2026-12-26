import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetElevenLabsKeysForTests } from '@/lib/ai/elevenlabs-keys';
import { resetGeminiKeysForTests } from '@/lib/ai/gemini-keys';

const generateContentMock = vi.fn();

vi.mock('@google/genai', () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: generateContentMock,
    };
  },
}));

import {
  cleanTranscriptOutput,
  normalizeAudioMimeType,
  transcribeSpeech,
} from '@/lib/ai/stt';

describe('stt helpers', () => {
  it('normalizes valid audio MIME types and strips codec params', () => {
    expect(normalizeAudioMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMimeType('audio/mp4')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('audio/x-m4a')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('audio/x-wav')).toBe('audio/wav');
    expect(normalizeAudioMimeType('audio/mp3')).toBe('audio/mpeg');
    expect(normalizeAudioMimeType('application/json')).toBeNull();
    expect(normalizeAudioMimeType('video/mp4')).toBeNull();
  });

  it('cleans transcript wrappers and filters silence placeholders', () => {
    expect(cleanTranscriptOutput('คำพูด: เปิดประตู')).toBe('เปิดประตู');
    expect(cleanTranscriptOutput('  ตอย  ')).toBe('ต่อย');
    expect(cleanTranscriptOutput('[silence]')).toBe('');
    expect(cleanTranscriptOutput('ไม่มีเสียงพูด')).toBe('');
  });
});

describe('transcribeSpeech cascade', () => {
  const sampleBase64 = Buffer.alloc(256, 1).toString('base64');
  const envBackup: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      'GEMINI_API_KEY',
      'GEMINI_API_KEYS',
      'OPENAI_API_KEY',
      'ELEVENLABS_API_KEY',
      'ELEVENLABS_API_KEYS',
    ]) {
      envBackup[key] = process.env[key];
      delete process.env[key];
    }
    resetGeminiKeysForTests();
    resetElevenLabsKeysForTests();
    generateContentMock.mockReset();
  });

  afterEach(() => {
    for (const [key, val] of Object.entries(envBackup)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    vi.unstubAllGlobals();
  });

  it('uses Gemini first when GEMINI_API_KEY is configured', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    generateContentMock.mockResolvedValueOnce({ text: '  เปิดประตูห้องใต้ดิน  ' });

    const res = await transcribeSpeech({
      audioBase64: sampleBase64,
      mimeType: 'audio/webm;codecs=opus',
      language: 'th-TH',
    });

    expect(res).toEqual({
      transcript: 'เปิดประตูห้องใต้ดิน',
      provider: 'gemini',
    });
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it('propagates contextHints into Gemini prompt and ElevenLabs keyterms', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    generateContentMock.mockResolvedValueOnce({ text: 'คุยกับรปภ.ชัย' });

    await transcribeSpeech({
      audioBase64: sampleBase64,
      mimeType: 'audio/webm',
      language: 'th-TH',
      contextHints: {
        location: 'โถงชั้น 1',
        castNames: ['รปภ.ชัย', 'บัว'],
        items: ['คีย์การ์ด'],
      },
    });

    const gemCall = generateContentMock.mock.calls[0][0];
    expect(JSON.stringify(gemCall.contents)).toContain('รปภ.ชัย');
    expect(JSON.stringify(gemCall.contents)).toContain('คีย์การ์ด');

    delete process.env.GEMINI_API_KEY;
    resetGeminiKeysForTests();
    process.env.ELEVENLABS_API_KEY = 'test-el-key';
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ text: 'รปภ.ชัย' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await transcribeSpeech({
      audioBase64: sampleBase64,
      mimeType: 'audio/ogg',
      contextHints: {
        castNames: ['รปภ.ชัย'],
        items: ['ขวานดับเพลิง'],
      },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const form = init.body as FormData;
    expect(String(form.get('keyterms'))).toContain('รปภ.ชัย');
    expect(String(form.get('keyterms'))).toContain('ขวานดับเพลิง');
  });

  it('falls back to OpenAI when Gemini key is absent', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ text: 'วิ่งหนีออกทางหลังบ้าน' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await transcribeSpeech({
      audioBase64: sampleBase64,
      mimeType: 'audio/mp4',
    });

    expect(res).toEqual({
      transcript: 'วิ่งหนีออกทางหลังบ้าน',
      provider: 'openai',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to ElevenLabs Scribe when Gemini and OpenAI are absent', async () => {
    process.env.ELEVENLABS_API_KEY = 'test-el-key';
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ text: 'ส่องไฟฉายไปที่หน้าต่าง' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await transcribeSpeech({
      audioBase64: sampleBase64,
      mimeType: 'audio/ogg',
    });

    expect(res).toEqual({
      transcript: 'ส่องไฟฉายไปที่หน้าต่าง',
      provider: 'elevenlabs',
    });
  });

  it('returns null when no STT providers are configured or MIME is unsupported', async () => {
    const noKeys = await transcribeSpeech({
      audioBase64: sampleBase64,
      mimeType: 'audio/webm',
    });
    expect(noKeys).toBeNull();

    process.env.GEMINI_API_KEY = 'test-gemini-key';
    const badMime = await transcribeSpeech({
      audioBase64: sampleBase64,
      mimeType: 'text/plain',
    });
    expect(badMime).toBeNull();
  });
});
