import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkPasscodeGate,
  checkRateLimit,
  getClientIp,
  readJsonBodyWithLimit,
  resetRateLimitStoreForTests,
} from '../rate-limit';

describe('security/rate-limit', () => {
  const originalAccessCode = process.env.IVOICE_ACCESS_CODE;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    delete process.env.IVOICE_ACCESS_CODE;
  });

  afterEach(() => {
    resetRateLimitStoreForTests();
    if (originalAccessCode === undefined) {
      delete process.env.IVOICE_ACCESS_CODE;
    } else {
      process.env.IVOICE_ACCESS_CODE = originalAccessCode;
    }
  });

  describe('getClientIp', () => {
    it('prefers x-real-ip over spoofed x-forwarded-for', () => {
      const req = new Request('http://localhost/api/test', {
        headers: {
          'x-real-ip': '203.0.113.9',
          'x-vercel-forwarded-for': '198.51.100.7',
          'x-forwarded-for': '1.2.3.4, 198.51.100.7',
        },
      });
      expect(getClientIp(req)).toBe('203.0.113.9');
    });

    it('uses x-vercel-forwarded-for when x-real-ip is absent', () => {
      const req = new Request('http://localhost/api/test', {
        headers: {
          'x-vercel-forwarded-for': '198.51.100.7',
          'x-forwarded-for': '1.2.3.4, 5.6.7.8',
        },
      });
      expect(getClientIp(req)).toBe('198.51.100.7');
    });

    it('uses rightmost non-empty hop of x-forwarded-for to defeat leftmost spoofing', () => {
      const reqA = new Request('http://localhost/api/test', {
        headers: { 'x-forwarded-for': '10.0.0.1, 198.51.100.42' },
      });
      const reqB = new Request('http://localhost/api/test', {
        headers: { 'x-forwarded-for': '10.0.0.2, 198.51.100.42, ' },
      });
      expect(getClientIp(reqA)).toBe('198.51.100.42');
      expect(getClientIp(reqB)).toBe('198.51.100.42');

      // Spoofing leftmost X-Forwarded-For must NOT bypass per-IP rate limit
      const r1 = checkRateLimit(reqA, { bucket: 'spoof-test', limit: 1 });
      const r2 = checkRateLimit(reqB, { bucket: 'spoof-test', limit: 1 });
      expect(r1.allowed).toBe(true);
      expect(r2.allowed).toBe(false);
    });
  });

  describe('globalThis store + LRU eviction', () => {
    it('caps total buckets under IP flood via LRU eviction', () => {
      for (let i = 0; i < 1200; i += 1) {
        const req = new Request('http://localhost/api/test', {
          headers: { 'x-real-ip': `198.51.${Math.floor(i / 255)}.${i % 255}` },
        });
        checkRateLimit(req, { bucket: 'flood', limit: 10 });
      }
      const store = (
        globalThis as typeof globalThis & {
          __ivoiceRateLimitLog?: Map<string, number[]>;
        }
      ).__ivoiceRateLimitLog;
      expect(store).toBeDefined();
      expect(store!.size).toBeLessThanOrEqual(1000);
    });
  });

  describe('checkPasscodeGate', () => {
    it('verifies matching and non-matching passcodes of differing lengths', () => {
      process.env.IVOICE_ACCESS_CODE = 'secret-pass-404';

      const okReq = new Request('http://localhost/api/test', {
        headers: { 'x-ivoice-code': encodeURIComponent('secret-pass-404') },
      });
      const shortWrongReq = new Request('http://localhost/api/test', {
        headers: { 'x-ivoice-code': 'x' },
      });
      const sameLenWrongReq = new Request('http://localhost/api/test', {
        headers: { 'x-ivoice-code': 'secret-pass-405' },
      });

      expect(checkPasscodeGate(okReq).authorized).toBe(true);
      expect(checkPasscodeGate(shortWrongReq).authorized).toBe(false);
      expect(checkPasscodeGate(sameLenWrongReq).authorized).toBe(false);
    });
  });

  describe('readJsonBodyWithLimit', () => {
    it('rejects chunked oversized body without Content-Length and cancels stream', async () => {
      let chunksEmitted = 0;
      let cancelled = false;
      const chunk = new Uint8Array(2048).fill(97); // 2KB of 'a'

      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksEmitted += 1;
          if (chunksEmitted > 50) {
            controller.close();
            return;
          }
          controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        },
      });

      const req = new Request('http://localhost/api/test', {
        method: 'POST',
        body: stream,
        // @ts-expect-error Node fetch requires duplex for ReadableStream bodies
        duplex: 'half',
      });

      const result = await readJsonBodyWithLimit(req, 4096);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.response.status).toBe(413);
      }
      expect(cancelled).toBe(true);
      expect(chunksEmitted).toBeLessThan(10);
    });

    it('parses valid JSON within limit', async () => {
      const req = new Request('http://localhost/api/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hello: 'world' }),
      });
      const result = await readJsonBodyWithLimit(req, 1024);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data).toEqual({ hello: 'world' });
      }
    });
  });
});
