import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkPasscodeGate,
  checkPluginLicenseGate,
  checkRateLimit,
  getClientIp,
  readJsonBodyWithLimit,
  resetRateLimitStoreForTests,
} from '../rate-limit';

describe('security/rate-limit', () => {
  const originalAccessCode = process.env.IVOICE_ACCESS_CODE;
  const originalPluginApiKeys = process.env.IVOICE_PLUGIN_API_KEYS;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    delete process.env.IVOICE_ACCESS_CODE;
    delete process.env.IVOICE_PLUGIN_API_KEYS;
  });

  afterEach(() => {
    resetRateLimitStoreForTests();
    if (originalAccessCode === undefined) {
      delete process.env.IVOICE_ACCESS_CODE;
    } else {
      process.env.IVOICE_ACCESS_CODE = originalAccessCode;
    }
    if (originalPluginApiKeys === undefined) {
      delete process.env.IVOICE_PLUGIN_API_KEYS;
    } else {
      process.env.IVOICE_PLUGIN_API_KEYS = originalPluginApiKeys;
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

  describe('checkPluginLicenseGate', () => {
    it('returns dev-open when IVOICE_PLUGIN_API_KEYS is unset or empty', () => {
      const req = new Request('http://localhost/api/v1/stories');
      expect(checkPluginLicenseGate(req)).toEqual({
        authorized: true,
        enforced: false,
        tenantId: 'dev-open',
      });

      process.env.IVOICE_PLUGIN_API_KEYS = '   ';
      expect(checkPluginLicenseGate(req)).toEqual({
        authorized: true,
        enforced: false,
        tenantId: 'dev-open',
      });
    });

    it('accepts valid x-ivoice-api-key and Bearer token and extracts tenantId', () => {
      process.env.IVOICE_PLUGIN_API_KEYS =
        'acme:sk_live_acme_123, bare_secret_456 beta:sk_beta_789';

      const headerReq = new Request('http://localhost/api/v1/stories', {
        headers: { 'x-ivoice-api-key': 'sk_live_acme_123' },
      });
      expect(checkPluginLicenseGate(headerReq)).toEqual({
        authorized: true,
        enforced: true,
        tenantId: 'acme',
      });

      const bearerReq = new Request('http://localhost/api/v1/stories', {
        headers: { authorization: 'Bearer sk_beta_789' },
      });
      expect(checkPluginLicenseGate(bearerReq)).toEqual({
        authorized: true,
        enforced: true,
        tenantId: 'beta',
      });

      const bareReq = new Request('http://localhost/api/v1/stories', {
        headers: { 'x-ivoice-api-key': 'bare_secret_456' },
      });
      expect(checkPluginLicenseGate(bareReq)).toEqual({
        authorized: true,
        enforced: true,
        tenantId: 'licensed',
      });
    });

    it('rejects missing or invalid key with 401 PLUGIN_LICENSE_REQUIRED', async () => {
      process.env.IVOICE_PLUGIN_API_KEYS = 'acme:sk_live_acme_123';

      const missingRes = checkPluginLicenseGate(
        new Request('http://localhost/api/v1/stories', {
          headers: { 'x-real-ip': '198.51.100.10' },
        })
      );
      expect(missingRes.authorized).toBe(false);
      expect(missingRes.enforced).toBe(true);
      expect(missingRes.response?.status).toBe(401);
      const body = (await missingRes.response!.json()) as {
        error: { code: string; message: string };
      };
      expect(body.error.code).toBe('PLUGIN_LICENSE_REQUIRED');

      const wrongRes = checkPluginLicenseGate(
        new Request('http://localhost/api/v1/stories', {
          headers: {
            'x-real-ip': '198.51.100.11',
            'x-ivoice-api-key': 'sk_wrong',
          },
        })
      );
      expect(wrongRes.authorized).toBe(false);
      expect(wrongRes.response?.status).toBe(401);
    });

    it('locks out client with 429 after repeated invalid API key attempts', () => {
      process.env.IVOICE_PLUGIN_API_KEYS = 'acme:sk_live_acme_123';

      for (let i = 0; i < 8; i += 1) {
        const res = checkPluginLicenseGate(
          new Request('http://localhost/api/v1/stories', {
            headers: {
              'x-real-ip': '198.51.100.99',
              'x-ivoice-api-key': 'bad-key',
            },
          })
        );
        expect(res.authorized).toBe(false);
        expect(res.response?.status).toBe(401);
      }

      const locked = checkPluginLicenseGate(
        new Request('http://localhost/api/v1/stories', {
          headers: {
            'x-real-ip': '198.51.100.99',
            'x-ivoice-api-key': 'sk_live_acme_123',
          },
        })
      );
      expect(locked.authorized).toBe(false);
      expect(locked.enforced).toBe(true);
      expect(locked.response?.status).toBe(429);
      expect(locked.response?.headers.get('retry-after')).toBeTruthy();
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
