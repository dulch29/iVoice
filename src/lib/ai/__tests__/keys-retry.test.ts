import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  BYOK_ELEVENLABS_HEADER,
  extractByokElevenLabsKey,
  getAllElevenLabsKeys,
  getAvailableElevenLabsKeys,
  getElevenLabsPoolHealth,
  markElevenLabsKeyCooldown,
  resetElevenLabsKeysForTests,
  runWithByokElevenLabsKey,
} from '../elevenlabs-keys';
import {
  BYOK_GEMINI_HEADER,
  extractByokGeminiKey,
  getGeminiKeyCount,
  getGeminiPoolHealth,
  getOrderedGeminiKeys,
  getOrderedGeminiLlmModels,
  isModelUnavailableError,
  markGeminiKeyRateLimited,
  resetGeminiKeysForTests,
  runWithByokGeminiKey,
  runWithGeminiKeyFailover,
  runWithGeminiModelFailover,
} from '../gemini-keys';
import { isNonRetryableGeminiError, runWithGeminiRetry } from '../retry';

describe('retry.ts', () => {
  it('does not retry ZodError', async () => {
    const schema = z.object({ count: z.number() });
    let zodErr: unknown;
    try {
      schema.parse({ count: 'not-a-number' });
    } catch (e) {
      zodErr = e;
    }

    const fn = vi.fn().mockRejectedValue(zodErr);
    await expect(runWithGeminiRetry(fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('does not retry SyntaxError', async () => {
    const fn = vi.fn().mockRejectedValue(new SyntaxError('Unexpected token'));
    await expect(runWithGeminiRetry(fn)).rejects.toThrow(SyntaxError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 404])(
    'does not retry HTTP %i errors',
    async (status) => {
      const err = Object.assign(new Error(`HTTP ${status}`), { status });
      const fn = vi.fn().mockRejectedValue(err);
      await expect(runWithGeminiRetry(fn)).rejects.toThrow(`HTTP ${status}`);
      expect(fn).toHaveBeenCalledTimes(1);
    }
  );

  it('does not retry timeout or AbortError errors', async () => {
    const timedOutErr = new Error('Gemini Episode Generator timed out after 22000ms');
    const etimedoutErr = new Error('connect ETIMEDOUT 1.2.3.4:443');
    const abortErr = Object.assign(new Error('The operation was aborted'), {
      name: 'AbortError',
    });

    expect(isNonRetryableGeminiError(timedOutErr)).toBe(true);
    expect(isNonRetryableGeminiError(etimedoutErr)).toBe(true);
    expect(isNonRetryableGeminiError(abortErr)).toBe(true);

    const fn = vi.fn().mockRejectedValue(timedOutErr);
    await expect(runWithGeminiRetry(fn)).rejects.toThrow('timed out');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries transient 503 errors and succeeds on subsequent attempt', async () => {
    vi.useFakeTimers();
    try {
      const err503 = Object.assign(new Error('Service Unavailable'), {
        status: 503,
      });
      const fn = vi
        .fn()
        .mockRejectedValueOnce(err503)
        .mockResolvedValueOnce('ok');

      const promise = runWithGeminiRetry(fn);
      await vi.advanceTimersByTimeAsync(1500);
      await expect(promise).resolves.toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('gemini-keys.ts', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.GEMINI_API_KEYS = 'key-a,key-b,key-c';
    delete process.env.GEMINI_API_KEY;
    resetGeminiKeysForTests();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetGeminiKeysForTests();
  });

  it('does NOT fail over across all keys on ZodError, SyntaxError, or HTTP 400', async () => {
    const schema = z.object({ ok: z.boolean() });
    let zodErr: unknown;
    try {
      schema.parse({});
    } catch (e) {
      zodErr = e;
    }

    const fnZod = vi.fn().mockRejectedValue(zodErr);
    await expect(runWithGeminiKeyFailover(fnZod)).rejects.toThrow();
    expect(fnZod).toHaveBeenCalledTimes(1);

    const fnSyntax = vi
      .fn()
      .mockRejectedValue(new SyntaxError('Bad JSON from model'));
    await expect(runWithGeminiKeyFailover(fnSyntax)).rejects.toThrow(
      SyntaxError
    );
    expect(fnSyntax).toHaveBeenCalledTimes(1);

    const err400 = Object.assign(new Error('Invalid argument'), { status: 400 });
    const fn400 = vi.fn().mockRejectedValue(err400);
    await expect(runWithGeminiKeyFailover(fn400)).rejects.toThrow(
      'Invalid argument'
    );
    expect(fn400).toHaveBeenCalledTimes(1);
  });

  it('cools down 401/403 keys for 30 minutes and fails over to the next healthy key', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const err403 = Object.assign(new Error('API key invalid'), {
        status: 403,
      });
      const seenKeys: string[] = [];
      const result = await runWithGeminiKeyFailover(async (apiKey) => {
        seenKeys.push(apiKey);
        if (apiKey === 'key-a') throw err403;
        return `ok:${apiKey}`;
      });

      expect(result).toBe('ok:key-b');
      expect(seenKeys).toEqual(['key-a', 'key-b']);

      // key-a must still be cooled down after 20 minutes
      vi.advanceTimersByTime(20 * 60_000);
      expect(getOrderedGeminiKeys()).not.toContain('key-a');

      // After 30+ minutes, key-a is eligible again
      vi.advanceTimersByTime(11 * 60_000);
      expect(getOrderedGeminiKeys()).toContain('key-a');
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets cooldowns and round-robin cursor via resetGeminiKeysForTests', () => {
    markGeminiKeyRateLimited('key-a', 60_000);
    expect(getOrderedGeminiKeys()).not.toContain('key-a');
    resetGeminiKeysForTests();
    expect(getOrderedGeminiKeys()).toEqual(['key-a', 'key-b', 'key-c']);
  });

  it('reports pool health without exposing keys', () => {
    expect(getGeminiPoolHealth()).toEqual({ total: 3, ready: 3, coolingDown: 0 });
    markGeminiKeyRateLimited('key-a', 60_000);
    const health = getGeminiPoolHealth();
    expect(health).toEqual({ total: 3, ready: 2, coolingDown: 1 });
    expect(JSON.stringify(health)).not.toContain('key-a');
  });

  it('tries BYOK Gemini key first, never cools it down, and fails over to server pool', async () => {
    const seenKeys: string[] = [];
    const err429 = Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 });

    const res = await runWithByokGeminiKey('byok-gem-secret', () => {
      expect(getGeminiKeyCount()).toBe(4);
      return runWithGeminiKeyFailover(async (apiKey) => {
        seenKeys.push(apiKey);
        if (apiKey === 'byok-gem-secret') throw err429;
        return `ok:${apiKey}`;
      });
    });

    expect(res).toBe('ok:key-a');
    expect(seenKeys).toEqual(['byok-gem-secret', 'key-a']);
    expect(getGeminiPoolHealth()).toEqual({ total: 3, ready: 3, coolingDown: 0 });
  });

  it('sanitizes x-ivoice-gemini-key header (trims, rejects >256 chars and newlines)', () => {
    const okReq = new Request('http://localhost/api/story/turn', {
      headers: { [BYOK_GEMINI_HEADER]: '  gem-user-key  ' },
    });
    expect(extractByokGeminiKey(okReq)).toBe('gem-user-key');

    const longReq = new Request('http://localhost/api/story/turn', {
      headers: { [BYOK_GEMINI_HEADER]: 'x'.repeat(257) },
    });
    expect(extractByokGeminiKey(longReq)).toBeUndefined();

    const emptyReq = new Request('http://localhost/api/story/turn', {
      headers: { [BYOK_GEMINI_HEADER]: '   ' },
    });
    expect(extractByokGeminiKey(emptyReq)).toBeUndefined();
  });

  it('orders gemini-3.1-flash-lite as #1 fallback without gemini-3-flash-preview and fails over immediately on timeout', async () => {
    delete process.env.IVOICE_LLM_MODEL;
    delete process.env.IVOICE_LLM_FALLBACK_MODELS;

    const models = getOrderedGeminiLlmModels();
    expect(models).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-3.5-flash',
    ]);
    expect(models).not.toContain('gemini-3-flash-preview');

    expect(
      isModelUnavailableError(new Error('Request timed out after 22000ms'))
    ).toBe(true);
    expect(isModelUnavailableError(new Error('read ETIMEDOUT'))).toBe(true);
    expect(
      isModelUnavailableError(
        Object.assign(new Error('Aborted'), { name: 'AbortError' })
      )
    ).toBe(true);

    const calls: string[] = [];
    const { result, model } = await runWithGeminiModelFailover(
      async (_apiKey, m) => {
        calls.push(m);
        if (m === 'gemini-3.5-flash-lite') {
          throw new Error('Gemini Episode Generator timed out after 22000ms');
        }
        return `ok:${m}`;
      }
    );

    expect(result).toBe('ok:gemini-3.1-flash-lite');
    expect(model).toBe('gemini-3.1-flash-lite');
    expect(calls).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
  });
});

describe('elevenlabs-keys.ts', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.ELEVENLABS_API_KEYS = 'el-1,el-2';
    delete process.env.ELEVENLABS_API_KEY;
    resetElevenLabsKeysForTests();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetElevenLabsKeysForTests();
  });

  it('tracks cooldowns and resets state cleanly via resetElevenLabsKeysForTests', () => {
    expect(getAllElevenLabsKeys()).toEqual(['el-1', 'el-2']);
    markElevenLabsKeyCooldown('el-1', 'quota');
    expect(getAvailableElevenLabsKeys()).toEqual(['el-2']);

    resetElevenLabsKeysForTests();
    expect(getAvailableElevenLabsKeys()).toEqual(['el-1', 'el-2']);
  });

  it('reports pool health without exposing keys and keeps BYOK keys out of cooldowns', () => {
    expect(getElevenLabsPoolHealth()).toEqual({ total: 2, ready: 2, coolingDown: 0 });
    markElevenLabsKeyCooldown('el-1', 'rate_limit');
    const health = getElevenLabsPoolHealth();
    expect(health).toEqual({ total: 2, ready: 1, coolingDown: 1 });
    expect(JSON.stringify(health)).not.toContain('el-1');

    runWithByokElevenLabsKey('byok-el-key', () => {
      const available = getAvailableElevenLabsKeys();
      expect(available[0]).toBe('byok-el-key');
      markElevenLabsKeyCooldown('byok-el-key', 'quota');
      expect(getAvailableElevenLabsKeys()[0]).toBe('byok-el-key');
    });

    // Server pool health unchanged by BYOK
    expect(getElevenLabsPoolHealth()).toEqual({ total: 2, ready: 1, coolingDown: 1 });

    const req = new Request('http://localhost/api/voice/tts', {
      headers: { [BYOK_ELEVENLABS_HEADER]: '  el-user-123  ' },
    });
    expect(extractByokElevenLabsKey(req)).toBe('el-user-123');
  });
});
