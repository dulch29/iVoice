import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

const MAX_BUCKETS = 1000;
const AUTH_FAIL_LIMIT = 8;
const AUTH_FAIL_WINDOW_MS = 5 * 60_000;
const requestLog = new Map<string, number[]>();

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

export function getEnvLimit(envKey: string, fallback: number): number {
  const raw = process.env[envKey]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp || 'local';
}

function pruneStaleEntries(now: number, windowMs: number): void {
  if (requestLog.size <= MAX_BUCKETS) return;
  const cutoff = now - windowMs;
  for (const [key, timestamps] of requestLog.entries()) {
    const recent = timestamps.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      requestLog.delete(key);
    } else {
      requestLog.set(key, recent);
    }
  }
}

function decodeHeaderValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isAuthLockedOut(request: Request): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - AUTH_FAIL_WINDOW_MS;
  const key = `auth-fail:${getClientIp(request)}`;
  const recent = (requestLog.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= AUTH_FAIL_LIMIT) {
    requestLog.set(key, recent);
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
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return { authorized: false };
  }

  return { authorized: timingSafeEqual(expectedBuf, providedBuf) };
}

export function checkRateLimit(
  request: Request,
  { bucket, limit, windowMs = 60_000 }: RateLimitConfig
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const ip = getClientIp(request);
  const key = `${bucket}:${ip}`;

  pruneStaleEntries(now, windowMs);

  const existing = requestLog.get(key) ?? [];
  const recent = existing.filter((ts) => ts > cutoff);

  if (recent.length >= limit) {
    requestLog.set(key, recent);
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  recent.push(now);
  requestLog.set(key, recent);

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

export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  const contentLength = request.headers.get('content-length');
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'ข้อมูลมีขนาดใหญ่เกินกำหนด' },
          { status: 413 }
        ),
      };
    }
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'ข้อมูลมีขนาดใหญ่เกินกำหนด' },
        { status: 413 }
      ),
    };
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
