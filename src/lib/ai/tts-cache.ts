import {
  BlobNotFoundError,
  get as blobGet,
  put as blobPut,
} from '@vercel/blob';
import { after } from 'next/server';
import type { VoiceProviderType } from '@/stories/types';

export type ServerTtsProvider = Exclude<VoiceProviderType, 'browser'>;

export interface CachedTtsAudio {
  audioBase64: string;
  mimeType: string;
  provider: ServerTtsProvider;
}

export type CacheLayer = 'ram' | 'blob' | 'miss';

const MAX_RAM_CACHE_ENTRIES = 80;
const BLOB_CACHE_PREFIX = 'ivoice-tts-cache/';
const BLOB_DEGRADED_COOLDOWN_MS = 10 * 60_000;

const PERSISTENT_PROVIDERS = new Set<ServerTtsProvider>([
  'elevenlabs',
  'gemini',
  'openai',
  'azure',
]);

const PROVIDER_TIER_RANK: Record<ServerTtsProvider, number> = {
  elevenlabs: 5,
  local: 4,
  gemini: 4,
  openai: 3,
  azure: 2,
  edge: 1,
  gtts: 0,
};

const globalForTtsCache = globalThis as typeof globalThis & {
  __ivoiceTtsRamCache?: Map<string, CachedTtsAudio>;
  __ivoiceTtsBlobDegradedUntil?: number;
};

const ramCache: Map<string, CachedTtsAudio> =
  globalForTtsCache.__ivoiceTtsRamCache ?? new Map<string, CachedTtsAudio>();
globalForTtsCache.__ivoiceTtsRamCache = ramCache;

export function resetTtsCacheForTests(): void {
  ramCache.clear();
  globalForTtsCache.__ivoiceTtsBlobDegradedUntil = 0;
}

function maybeMarkTtsBlobDegraded(error: unknown): void {
  if (
    error instanceof Error &&
    /suspended|quota|limit|forbidden|unauthorized|access denied/i.test(
      error.message
    )
  ) {
    globalForTtsCache.__ivoiceTtsBlobDegradedUntil =
      Date.now() + BLOB_DEGRADED_COOLDOWN_MS;
  }
}

export function isTtsBlobCacheEnabled(): boolean {
  if (process.env.IVOICE_TTS_BLOB_CACHE?.trim() === 'false') {
    return false;
  }
  if ((globalForTtsCache.__ivoiceTtsBlobDegradedUntil ?? 0) > Date.now()) {
    return false;
  }
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function setRamCache(key: string, value: CachedTtsAudio): void {
  const existing = ramCache.get(key);
  if (
    existing &&
    value.provider === 'gtts' &&
    PROVIDER_TIER_RANK[existing.provider] > PROVIDER_TIER_RANK[value.provider]
  ) {
    return;
  }

  if (ramCache.has(key)) {
    ramCache.delete(key);
  } else if (ramCache.size >= MAX_RAM_CACHE_ENTRIES) {
    const oldestKey = ramCache.keys().next().value;
    if (oldestKey) ramCache.delete(oldestKey);
  }
  ramCache.set(key, value);
}

function blobPathForKey(key: string): string {
  return `${BLOB_CACHE_PREFIX}${key}.json`;
}

export async function getCachedTtsAudio(
  key: string
): Promise<{ result: CachedTtsAudio; layer: 'ram' | 'blob' } | null> {
  const fromRam = ramCache.get(key);
  if (fromRam) {
    // Refresh RAM LRU order on hit
    ramCache.delete(key);
    ramCache.set(key, fromRam);
    return { result: fromRam, layer: 'ram' };
  }

  if (!isTtsBlobCacheEnabled()) {
    return null;
  }

  try {
    const res = await blobGet(blobPathForKey(key), {
      access: 'private',
      useCache: true,
    });
    if (!res || res.statusCode !== 200 || !res.stream) {
      return null;
    }
    const raw = await new Response(res.stream).text();
    const parsed = JSON.parse(raw) as Partial<CachedTtsAudio>;
    if (
      typeof parsed.audioBase64 === 'string' &&
      parsed.audioBase64.length > 0 &&
      typeof parsed.mimeType === 'string' &&
      typeof parsed.provider === 'string'
    ) {
      const hydrated: CachedTtsAudio = {
        audioBase64: parsed.audioBase64,
        mimeType: parsed.mimeType,
        provider: parsed.provider as ServerTtsProvider,
      };
      setRamCache(key, hydrated);
      return { result: hydrated, layer: 'blob' };
    }
  } catch (error) {
    if (!(error instanceof BlobNotFoundError)) {
      maybeMarkTtsBlobDegraded(error);
      console.warn('[iVoice TTS Cache] Blob read failed:', error);
    }
  }

  return null;
}

export function storeCachedTtsAudio(key: string, value: CachedTtsAudio): void {
  setRamCache(key, value);

  if (!isTtsBlobCacheEnabled() || !PERSISTENT_PROVIDERS.has(value.provider)) {
    return;
  }

  const persist = async () => {
    try {
      await blobPut(blobPathForKey(key), JSON.stringify(value), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
      });
    } catch (error) {
      maybeMarkTtsBlobDegraded(error);
      console.warn('[iVoice TTS Cache] Blob write failed:', error);
    }
  };

  try {
    after(persist);
  } catch {
    // Outside a Next.js request context (e.g. scripts or unit tests)
    void persist();
  }
}
