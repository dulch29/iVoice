import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  getAllElevenLabsKeys,
  getAvailableElevenLabsKeys,
  markElevenLabsKeyCooldown,
  resetElevenLabsKeysForTests,
} from '../elevenlabs-keys';
import {
  getOrderedGeminiKeys,
  markGeminiKeyRateLimited,
  resetGeminiKeysForTests,
  runWithGeminiKeyFailover,
} from '../gemini-keys';
import { runWithGeminiRetry } from '../retry';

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
});
