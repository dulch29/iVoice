import { runWithGeminiRetry } from './retry';

const DEFAULT_COOLDOWN_MS = 60_000;
const AUTH_ERROR_COOLDOWN_MS = 30 * 60_000;

const keyCooldowns = new Map<string, number>();
let roundRobinCursor = 0;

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
  return getAllGeminiKeys().length;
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
  keyCooldowns.set(apiKey, Date.now() + cooldownMs);
}

export function getOrderedGeminiKeys(): string[] {
  const keys = getAllGeminiKeys();
  if (keys.length <= 1) return keys;

  const start = roundRobinCursor % keys.length;
  roundRobinCursor = (roundRobinCursor + 1) % keys.length;
  const rotated = [...keys.slice(start), ...keys.slice(0, start)];

  const now = Date.now();
  const ready = rotated.filter((k) => (keyCooldowns.get(k) ?? 0) <= now);
  return ready.length > 0 ? ready : rotated;
}

export async function runWithGeminiKeyFailover<T>(
  fn: (apiKey: string) => Promise<T>
): Promise<T> {
  const keys = getOrderedGeminiKeys();
  if (keys.length === 0) {
    throw new Error('No Gemini API keys configured');
  }

  let lastError: unknown;

  for (let i = 0; i < keys.length; i++) {
    const apiKey = keys[i];
    try {
      return await runWithGeminiRetry(async () => {
        try {
          return await fn(apiKey);
        } catch (err) {
          if (isRateLimitError(err) && i < keys.length - 1) {
            markGeminiKeyRateLimited(apiKey);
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
        markGeminiKeyRateLimited(apiKey, AUTH_ERROR_COOLDOWN_MS);
        if (i < keys.length - 1) continue;
        throw unwrapped;
      }
      if (isRateLimitError(unwrapped)) {
        markGeminiKeyRateLimited(apiKey);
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
