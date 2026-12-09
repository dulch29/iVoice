const RATE_LIMIT_COOLDOWN_MS = 60_000;
const QUOTA_EXHAUSTED_COOLDOWN_MS = 30 * 60_000;

const keyCooldowns = new Map<string, number>();
let roundRobinCursor = 0;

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
  return getAllElevenLabsKeys().length;
}

export function markElevenLabsKeyCooldown(
  apiKey: string,
  reason: 'quota' | 'rate_limit'
): void {
  const duration =
    reason === 'quota' ? QUOTA_EXHAUSTED_COOLDOWN_MS : RATE_LIMIT_COOLDOWN_MS;
  keyCooldowns.set(apiKey, Date.now() + duration);
}

/**
 * Returns non-cooled-down ElevenLabs keys rotated via round-robin.
 * Returns an empty array if every configured key is currently cooling down.
 */
export function getAvailableElevenLabsKeys(): string[] {
  const keys = getAllElevenLabsKeys();
  if (keys.length === 0) return [];

  const start = roundRobinCursor % keys.length;
  roundRobinCursor = (roundRobinCursor + 1) % keys.length;
  const rotated = [...keys.slice(start), ...keys.slice(0, start)];

  const now = Date.now();
  return rotated.filter((k) => (keyCooldowns.get(k) ?? 0) <= now);
}
