import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

const MAX_BUCKETS = 1000;
const AUTH_FAIL_LIMIT = 8;
const AUTH_FAIL_WINDOW_MS = 5 * 60_000;

const globalForRateLimit = globalThis as typeof globalThis & {
  __ivoiceRateLimitLog?: Map<string, number[]>;
};

const requestLog: Map<string, number[]> =
  globalForRateLimit.__ivoiceRateLimitLog ?? new Map<string, number[]>();
globalForRateLimit.__ivoiceRateLimitLog = requestLog;

export interface RateLimitConfig {
  bucket: string;
  limit: number;
  windowMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function resetRateLimitStoreForTests(): void {
  requestLog.clear();
}

export function getEnvLimit(envKey: string, fallback: number): number {
  const raw = process.env[envKey]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getRightmostHeaderHop(raw: string | null): string | null {
  if (!raw) return null;
  const parts = raw.split(',');
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const hop = parts[i]?.trim();
    if (hop) return hop;
  }
  return null;
}

export function getClientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const vercelForwarded = getRightmostHeaderHop(
    request.headers.get('x-vercel-forwarded-for')
  );
  if (vercelForwarded) return vercelForwarded;

  const forwarded = getRightmostHeaderHop(
    request.headers.get('x-forwarded-for')
  );
  if (forwarded) return forwarded;

  return 'local';
}

function setBucketLru(key: string, timestamps: number[]): void {
  requestLog.delete(key);
  requestLog.set(key, timestamps);
}

function enforceBucketCap(now: number, windowMs: number): void {
  if (requestLog.size <= MAX_BUCKETS) return;
  const cutoff = now - windowMs;
  for (const [key, timestamps] of requestLog.entries()) {
    const recent = timestamps.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      requestLog.delete(key);
    } else if (recent.length !== timestamps.length) {
      requestLog.set(key, recent);
    }
  }
  while (requestLog.size > MAX_BUCKETS) {
    const oldestKey = requestLog.keys().next().value;
    if (oldestKey === undefined) break;
    requestLog.delete(oldestKey);
  }
}

function decodeHeaderValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function isAuthLockedOut(request: Request): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - AUTH_FAIL_WINDOW_MS;
  const key = `auth-fail:${getClientIp(request)}`;
  const recent = (requestLog.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= AUTH_FAIL_LIMIT) {
    setBucketLru(key, recent);
    const oldest = recent[0] ?? now;
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((oldest + AUTH_FAIL_WINDOW_MS - now) / 1000)),
    };
  }
  return { locked: false, retryAfterSec: 0 };
}

export function checkPasscodeGate(request: Request): { authorized: boolean } {
  const expected = process.env.IVOICE_ACCESS_CODE?.trim();
  if (!expected) {
    return { authorized: true };
  }

  const rawHeader = request.headers.get('x-ivoice-code')?.trim() ?? '';
  const provided = decodeHeaderValue(rawHeader).trim();
  const expectedHash = sha256Digest(expected);
  const providedHash = sha256Digest(provided);

  return { authorized: timingSafeEqual(expectedHash, providedHash) };
}

export interface PluginLicenseGateResult {
  authorized: boolean;
  enforced: boolean;
  tenantId?: string;
  response?: NextResponse;
}

interface PluginApiKeyEntry {
  tenantId: string;
  secret: string;
}

function parsePluginApiKeys(raw: string): PluginApiKeyEntry[] {
  const tokens = raw
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const entries: PluginApiKeyEntry[] = [];
  for (const token of tokens) {
    const sep = token.indexOf(':');
    if (sep > 0 && sep < token.length - 1) {
      const tenantId = token.slice(0, sep).trim();
      const secret = token.slice(sep + 1).trim();
      if (tenantId && secret) {
        entries.push({ tenantId, secret });
      }
    } else if (sep === -1) {
      entries.push({ tenantId: 'licensed', secret: token });
    }
  }
  return entries;
}

function extractPluginApiKey(request: Request): string {
  const direct = request.headers.get('x-ivoice-api-key')?.trim();
  if (direct) return direct;

  const authHeader = request.headers.get('authorization')?.trim();
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader);
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  return '';
}

export function checkPluginLicenseGate(request: Request): PluginLicenseGateResult {
  const raw = process.env.IVOICE_PLUGIN_API_KEYS?.trim();
  if (!raw) {
    return { authorized: true, enforced: false, tenantId: 'dev-open' };
  }

  const entries = parsePluginApiKeys(raw);
  if (entries.length === 0) {
    return { authorized: true, enforced: false, tenantId: 'dev-open' };
  }

  const lock = isAuthLockedOut(request);
  if (lock.locked) {
    return {
      authorized: false,
      enforced: true,
      response: NextResponse.json(
        {
          error: {
            code: 'AUTH_RATE_LIMITED',
            message: 'Too many invalid API key attempts. Please try again later.',
          },
        },
        {
          status: 429,
          headers: { 'Retry-After': String(lock.retryAfterSec) },
        }
      ),
    };
  }

  const provided = extractPluginApiKey(request);
  let matchedTenantId: string | undefined;

  if (provided) {
    const providedHash = sha256Digest(provided);
    for (const entry of entries) {
      const expectedHash = sha256Digest(entry.secret);
      if (timingSafeEqual(expectedHash, providedHash) && matchedTenantId === undefined) {
        matchedTenantId = entry.tenantId;
      }
    }
  }

  if (matchedTenantId !== undefined) {
    return { authorized: true, enforced: true, tenantId: matchedTenantId };
  }

  checkRateLimit(request, {
    bucket: 'auth-fail',
    limit: AUTH_FAIL_LIMIT,
    windowMs: AUTH_FAIL_WINDOW_MS,
  });

  return {
    authorized: false,
    enforced: true,
    response: NextResponse.json(
      {
        error: {
          code: 'PLUGIN_LICENSE_REQUIRED',
          message: 'Valid iVoice plugin API key required',
        },
      },
      { status: 401 }
    ),
  };
}

export function checkRateLimit(
  request: Request,
  { bucket, limit, windowMs = 60_000 }: RateLimitConfig
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const ip = getClientIp(request);
  const key = `${bucket}:${ip}`;

  const existing = requestLog.get(key) ?? [];
  const recent = existing.filter((ts) => ts > cutoff);

  if (recent.length >= limit) {
    setBucketLru(key, recent);
    enforceBucketCap(now, windowMs);
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  recent.push(now);
  setBucketLru(key, recent);
  enforceBucketCap(now, windowMs);

  return {
    allowed: true,
    remaining: Math.max(0, limit - recent.length),
    retryAfterSec: 0,
  };
}

export function guardApiRequest(
  request: Request,
  config: RateLimitConfig
): NextResponse | null {
  if (process.env.IVOICE_ACCESS_CODE?.trim()) {
    const lock = isAuthLockedOut(request);
    if (lock.locked) {
      return NextResponse.json(
        {
          error: 'ใส่รหัสผ่านผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่',
          code: 'AUTH_RATE_LIMITED',
          retryAfterSec: lock.retryAfterSec,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(lock.retryAfterSec) },
        }
      );
    }

    const auth = checkPasscodeGate(request);
    if (!auth.authorized) {
      checkRateLimit(request, {
        bucket: 'auth-fail',
        limit: AUTH_FAIL_LIMIT,
        windowMs: AUTH_FAIL_WINDOW_MS,
      });
      return NextResponse.json(
        { error: 'กรุณาใส่รหัสผ่านเพื่อเข้าเล่น', code: 'PASSCODE_REQUIRED' },
        { status: 401 }
      );
    }
  }

  const rate = checkRateLimit(request, config);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: 'ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',
        code: 'RATE_LIMITED',
        retryAfterSec: rate.retryAfterSec,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  return null;
}

function payloadTooLargeResponse(): NextResponse {
  return NextResponse.json(
    { error: 'ข้อมูลมีขนาดใหญ่เกินกำหนด' },
    { status: 413 }
  );
}

export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  const contentLength = request.headers.get('content-length');
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, response: payloadTooLargeResponse() };
    }
  }

  let raw: string;
  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return { ok: false, response: payloadTooLargeResponse() };
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }

    raw = Buffer.concat(chunks, totalBytes).toString('utf8');
  } else {
    raw = await request.text();
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      return { ok: false, response: payloadTooLargeResponse() };
    }
  }

  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'รูปแบบข้อมูลไม่ถูกต้อง' },
        { status: 400 }
      ),
    };
  }
}
