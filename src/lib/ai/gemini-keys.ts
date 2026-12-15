import { AsyncLocalStorage } from 'node:async_hooks';
import { runWithGeminiRetry } from './retry';

const DEFAULT_COOLDOWN_MS = 60_000;
const AUTH_ERROR_COOLDOWN_MS = 30 * 60_000;
const MAX_BYOK_KEY_LENGTH = 256;

export const BYOK_GEMINI_HEADER = 'x-ivoice-gemini-key';

const keyCooldowns = new Map<string, number>();
let roundRobinCursor = 0;

const byokGeminiStorage = new AsyncLocalStorage<string>();

export interface KeyPoolHealth {
  total: number;
  ready: number;
  coolingDown: number;
}

export function sanitizeByokKey(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_BYOK_KEY_LENGTH) return undefined;
  if (/[\r\n]/.test(trimmed)) return undefined;
  return trimmed;
}

export function extractByokGeminiKey(request: Request): string | undefined {
  return sanitizeByokKey(request.headers.get(BYOK_GEMINI_HEADER));
}

export function getByokGeminiKey(): string | undefined {
  return byokGeminiStorage.getStore();
}

export function runWithByokGeminiKey<T>(
  byokKey: string | undefined,
  fn: () => T
): T {
  const sanitized = sanitizeByokKey(byokKey);
  if (!sanitized) return fn();
  return byokGeminiStorage.run(sanitized, fn);
}

export function resetGeminiKeysForTests(): void {
  keyCooldowns.clear();
  roundRobinCursor = 0;
}

export function getAllGeminiKeys(): string[] {
  const poolRaw = process.env.GEMINI_API_KEYS?.trim() ?? '';
  const singleRaw = process.env.GEMINI_API_KEY?.trim() ?? '';

  const parts = [...poolRaw.split(/[\s,]+/), singleRaw]
    .map((k) => k.trim())
    .filter(Boolean);

  return Array.from(new Set(parts));
}

export function getGeminiKeyCount(): number {
  const serverKeys = getAllGeminiKeys();
  const byok = getByokGeminiKey();
  if (byok && !serverKeys.includes(byok)) {
    return serverKeys.length + 1;
  }
  return serverKeys.length;
}

export function getGeminiPoolHealth(): KeyPoolHealth {
  const keys = getAllGeminiKeys();
  const now = Date.now();
  let coolingDown = 0;
  for (const key of keys) {
    if ((keyCooldowns.get(key) ?? 0) > now) {
      coolingDown += 1;
    }
  }
  return {
    total: keys.length,
    ready: keys.length - coolingDown,
    coolingDown,
  };
}

export function isRateLimitError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const status = (error as { status?: unknown }).status;
  if (status === 429) return true;
  const message =
    error instanceof Error
      ? error.message
      : String((error as { message?: unknown }).message ?? '');
  return /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(message);
}

function isAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const status = (error as { status?: unknown }).status;
  return status === 401 || status === 403;
}

function isNonFailoverError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if (error instanceof SyntaxError) return true;
  const name = (error as { name?: unknown }).name;
  if (name === 'ZodError' || name === 'SyntaxError') return true;
  const status = (error as { status?: unknown }).status;
  return status === 400;
}

export function markGeminiKeyRateLimited(
  apiKey: string,
  cooldownMs = DEFAULT_COOLDOWN_MS
): void {
  // Never store BYOK keys in shared server cooldown state
  if (apiKey === getByokGeminiKey()) return;
  keyCooldowns.set(apiKey, Date.now() + cooldownMs);
}

export function getOrderedGeminiKeys(byokKey?: string): string[] {
  const effectiveByok = sanitizeByokKey(byokKey) ?? getByokGeminiKey();
  const keys = getAllGeminiKeys();

  let serverOrdered: string[] = keys;
  if (keys.length > 1) {
    const start = roundRobinCursor % keys.length;
    roundRobinCursor = (roundRobinCursor + 1) % keys.length;
    const rotated = [...keys.slice(start), ...keys.slice(0, start)];

    const now = Date.now();
    const ready = rotated.filter((k) => (keyCooldowns.get(k) ?? 0) <= now);
    serverOrdered = ready.length > 0 ? ready : rotated;
  }

  if (!effectiveByok) {
    return serverOrdered;
  }
  return [effectiveByok, ...serverOrdered.filter((k) => k !== effectiveByok)];
}

export async function runWithGeminiKeyFailover<T>(
  fn: (apiKey: string) => Promise<T>,
  opts?: { byokKey?: string }
): Promise<T> {
  const effectiveByok = sanitizeByokKey(opts?.byokKey) ?? getByokGeminiKey();
  const keys = getOrderedGeminiKeys(effectiveByok);
  if (keys.length === 0) {
    throw new Error('No Gemini API keys configured');
  }

  let lastError: unknown;

  for (let i = 0; i < keys.length; i++) {
    const apiKey = keys[i];
    const isByok = Boolean(effectiveByok && apiKey === effectiveByok);
    try {
      return await runWithGeminiRetry(async () => {
        try {
          return await fn(apiKey);
        } catch (err) {
          if (isRateLimitError(err) && i < keys.length - 1) {
            if (!isByok) {
              markGeminiKeyRateLimited(apiKey);
            }
            // Break out of inner retry immediately so outer loop fails over to next key
            throw Object.assign(new Error('KEY_RATE_LIMITED'), {
              status: 400,
              cause: err,
            });
          }
          throw err;
        }
      });
    } catch (err) {
      const unwrapped =
        err instanceof Error &&
        err.message === 'KEY_RATE_LIMITED' &&
        'cause' in err
          ? (err as { cause?: unknown }).cause
          : err;
      lastError = unwrapped;

      if (isNonFailoverError(unwrapped)) {
        throw unwrapped;
      }
      if (isAuthError(unwrapped)) {
        if (!isByok) {
          markGeminiKeyRateLimited(apiKey, AUTH_ERROR_COOLDOWN_MS);
        }
        if (i < keys.length - 1) continue;
        throw unwrapped;
      }
      if (isRateLimitError(unwrapped)) {
        if (!isByok) {
          markGeminiKeyRateLimited(apiKey);
        }
        continue;
      }
      // For non-rate-limit transient errors (e.g. 503 after retries), try next key if available
      if (i < keys.length - 1) {
        continue;
      }
    }
  }

  throw lastError ?? new Error('All Gemini API keys failed');
}
