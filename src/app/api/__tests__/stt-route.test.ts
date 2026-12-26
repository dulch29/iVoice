import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRateLimitStoreForTests } from '@/lib/security/rate-limit';

const transcribeSpeechMock = vi.fn();

vi.mock('@/lib/ai/stt', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ai/stt')>();
  return {
    ...actual,
    transcribeSpeech: (...args: unknown[]) => transcribeSpeechMock(...args),
  };
});

import { POST } from '@/app/api/voice/stt/route';

function makeRequest(body: unknown): Request {
  return new Request('http://localhost:3000/api/voice/stt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/voice/stt', () => {
  beforeEach(() => {
    resetRateLimitStoreForTests();
    transcribeSpeechMock.mockReset();
  });

  it('returns 400 on invalid payload or unsupported MIME type', async () => {
    const badBody = await POST(makeRequest({ audioBase64: '' }));
    expect(badBody.status).toBe(400);

    const badMime = await POST(
      makeRequest({
        audioBase64: 'AAAA',
        mimeType: 'application/pdf',
      })
    );
    expect(badMime.status).toBe(400);
  });

  it('returns 503 when no STT provider is available', async () => {
    transcribeSpeechMock.mockResolvedValueOnce(null);

    const res = await POST(
      makeRequest({
        audioBase64: Buffer.alloc(200, 1).toString('base64'),
        mimeType: 'audio/webm;codecs=opus',
      })
    );
    expect(res.status).toBe(503);
    const json = (await res.json()) as { code?: string };
    expect(json.code).toBe('stt_unavailable');
  });

  it('returns 200 with transcript and X-STT-Provider header on success', async () => {
    transcribeSpeechMock.mockResolvedValueOnce({
      transcript: 'เปิดประตู',
      provider: 'gemini',
    });

    const res = await POST(
      makeRequest({
        audioBase64: Buffer.alloc(200, 1).toString('base64'),
        mimeType: 'audio/webm',
        language: 'th-TH',
        contextHints: {
          storyTitle: 'โรงพยาบาลร้างหลังอุบัติเหตุ',
          location: 'ห้อง ER',
          castNames: ['รปภ.ชัย', 'บัว'],
          items: ['ขวานดับเพลิง'],
        },
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('X-STT-Provider')).toBe('gemini');
    expect(transcribeSpeechMock).toHaveBeenCalledWith(
      expect.objectContaining({
        contextHints: expect.objectContaining({
          location: 'ห้อง ER',
          castNames: ['รปภ.ชัย', 'บัว'],
        }),
      })
    );
    const json = (await res.json()) as { transcript: string; provider: string };
    expect(json).toEqual({
      transcript: 'เปิดประตู',
      provider: 'gemini',
    });
  });
});
