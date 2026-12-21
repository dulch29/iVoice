import { AsyncLocalStorage } from 'node:async_hooks';

const RATE_LIMIT_COOLDOWN_MS = 60_000;
const QUOTA_EXHAUSTED_COOLDOWN_MS = 30 * 60_000;
const MAX_BYOK_KEY_LENGTH = 256;

export const BYOK_ELEVENLABS_HEADER = 'x-ivoice-elevenlabs-key';

const keyCooldowns = new Map<string, number>();
let roundRobinCursor = 0;

const byokElevenLabsStorage = new AsyncLocalStorage<string>();

export interface ElevenLabsPoolHealth {
  total: number;
  ready: number;
  coolingDown: number;
}

function sanitizeByokKey(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_BYOK_KEY_LENGTH) return undefined;
  if (/[\r\n]/.test(trimmed)) return undefined;
  return trimmed;
}

export function extractByokElevenLabsKey(request: Request): string | undefined {
  return sanitizeByokKey(request.headers.get(BYOK_ELEVENLABS_HEADER));
}

export function getByokElevenLabsKey(): string | undefined {
  return byokElevenLabsStorage.getStore();
}

export function runWithByokElevenLabsKey<T>(
  byokKey: string | undefined,
  fn: () => T
): T {
  const sanitized = sanitizeByokKey(byokKey);
  if (!sanitized) return fn();
  return byokElevenLabsStorage.run(sanitized, fn);
}

export function resetElevenLabsKeysForTests(): void {
  keyCooldowns.clear();
  roundRobinCursor = 0;
}

export function getAllElevenLabsKeys(): string[] {
  const poolRaw = process.env.ELEVENLABS_API_KEYS?.trim() ?? '';
  const singleRaw = process.env.ELEVENLABS_API_KEY?.trim() ?? '';

  const parts = [...poolRaw.split(/[\s,]+/), singleRaw]
    .map((k) => k.trim())
    .filter(Boolean);

  return Array.from(new Set(parts));
}

export function getElevenLabsKeyCount(): number {
  const serverKeys = getAllElevenLabsKeys();
  const byok = getByokElevenLabsKey();
  if (byok && !serverKeys.includes(byok)) {
    return serverKeys.length + 1;
  }
  return serverKeys.length;
}

export function getElevenLabsPoolHealth(): ElevenLabsPoolHealth {
  const keys = getAllElevenLabsKeys();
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

export function markElevenLabsKeyCooldown(
  apiKey: string,
  reason: 'quota' | 'rate_limit'
): void {
  // Never store BYOK keys in shared server cooldown state
  if (apiKey === getByokElevenLabsKey()) return;
  const duration =
    reason === 'quota' ? QUOTA_EXHAUSTED_COOLDOWN_MS : RATE_LIMIT_COOLDOWN_MS;
  keyCooldowns.set(apiKey, Date.now() + duration);
}

/**
 * Returns non-cooled-down ElevenLabs keys rotated via round-robin,
 * with any request-scoped BYOK key placed first.
 * Returns an empty array if every configured key is currently cooling down and no BYOK key is set.
 */
export function getAvailableElevenLabsKeys(byokKey?: string): string[] {
  const effectiveByok = sanitizeByokKey(byokKey) ?? getByokElevenLabsKey();
  const keys = getAllElevenLabsKeys();

  let serverAvailable: string[] = [];
  if (keys.length > 0) {
    const start = roundRobinCursor % keys.length;
    roundRobinCursor = (roundRobinCursor + 1) % keys.length;
    const rotated = [...keys.slice(start), ...keys.slice(0, start)];

    const now = Date.now();
    serverAvailable = rotated.filter((k) => (keyCooldowns.get(k) ?? 0) <= now);
  }

  if (!effectiveByok) {
    return serverAvailable;
  }
  return [effectiveByok, ...serverAvailable.filter((k) => k !== effectiveByok)];
}
