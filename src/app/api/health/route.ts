import { connection, NextResponse } from 'next/server';
import {
  getAllElevenLabsKeys,
  getElevenLabsKeyCount,
  getElevenLabsPoolHealth,
} from '@/lib/ai/elevenlabs-keys';
import {
  getAllGeminiKeys,
  getGeminiKeyCount,
  getGeminiPoolHealth,
} from '@/lib/ai/gemini-keys';
import {
  getTtsRoutingMode,
  isAzureTtsConfigured,
  isLocalTtsConfigured,
  isOpenAiTtsConfigured,
} from '@/lib/ai/tts';
import { isTtsBlobCacheEnabled } from '@/lib/ai/tts-cache';
import { getRoomStorageMode } from '@/lib/multiplayer/room-store';
import { checkPasscodeGate } from '@/lib/security/rate-limit';
import { STORIES } from '@/stories/registry';

const PROBE_TIMEOUT_MS = 3_000;

interface ElevenLabsKeyProbe {
  index: number;
  status: string;
  remainingChars?: number;
}

interface LiveProbeResult {
  elevenlabsRemainingChars: number;
  elevenlabsKeys: ElevenLabsKeyProbe[];
  geminiLiveOk: boolean;
}

async function runLiveProbe(): Promise<LiveProbeResult> {
  const elKeys = getAllElevenLabsKeys();
  const geminiKey = getAllGeminiKeys()[0];

  const elProbesPromise = Promise.all(
    elKeys.map(async (apiKey, idx): Promise<ElevenLabsKeyProbe> => {
      try {
        const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
          method: 'GET',
          headers: { 'xi-api-key': apiKey },
          signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        });
        if (!res.ok) {
          return { index: idx + 1, status: `http_${res.status}` };
        }
        const data = (await res.json()) as {
          character_count?: number;
          character_limit?: number;
        };
        const limit =
          typeof data.character_limit === 'number' ? data.character_limit : 0;
        const used =
          typeof data.character_count === 'number' ? data.character_count : 0;
        const remainingChars = Math.max(0, limit - used);
        return { index: idx + 1, status: 'ok', remainingChars };
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        return {
          index: idx + 1,
          status: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'error',
        };
      }
    })
  );

  const geminiProbePromise = (async (): Promise<boolean> => {
    if (!geminiKey) return false;
    try {
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
        {
          method: 'GET',
          headers: { 'x-goog-api-key': geminiKey },
          signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        }
      );
      return res.ok;
    } catch {
      return false;
    }
  })();

  const [elevenlabsKeys, geminiLiveOk] = await Promise.all([
    elProbesPromise,
    geminiProbePromise,
  ]);

  const elevenlabsRemainingChars = elevenlabsKeys.reduce(
    (sum, item) => sum + (item.remainingChars ?? 0),
    0
  );

  return {
    elevenlabsRemainingChars,
    elevenlabsKeys,
    geminiLiveOk,
  };
}

export async function GET(request?: Request) {
  await connection();

  const geminiKeysCount = getGeminiKeyCount();
  const elevenLabsKeysCount = getElevenLabsKeyCount();
  const localTtsConfigured = isLocalTtsConfigured();
  const openaiTtsConfigured = isOpenAiTtsConfigured();
  const azureTtsConfigured = isAzureTtsConfigured();
  const localAiConfigured = Boolean(process.env.IVOICE_OPENAI_BASE_URL?.trim());
  const passcodeEnabled = Boolean(process.env.IVOICE_ACCESS_CODE?.trim());

  const includeDiagnostics =
    process.env.NODE_ENV !== 'production' ||
    (passcodeEnabled && Boolean(request && checkPasscodeGate(request).authorized));

  let wantsProbe = false;
  if (includeDiagnostics && request) {
    try {
      wantsProbe = new URL(request.url).searchParams.get('probe') === '1';
    } catch {
      wantsProbe = false;
    }
  }

  const probe = wantsProbe ? await runLiveProbe() : undefined;

  const payload = {
    ok: true,
    llmConfigured: localAiConfigured || geminiKeysCount > 0,
    ttsConfigured:
      localTtsConfigured ||
      elevenLabsKeysCount > 0 ||
      geminiKeysCount > 0 ||
      openaiTtsConfigured ||
      azureTtsConfigured,
    localTtsConfigured,
    storageMode: getRoomStorageMode(),
    storiesCount: Object.keys(STORIES).length,
    timestamp: new Date().toISOString(),
    ...(includeDiagnostics
      ? {
          localAiConfigured,
          geminiKeysCount,
          elevenLabsKeysCount,
          openaiTtsConfigured,
          azureTtsConfigured,
          ttsRoutingMode: getTtsRoutingMode(),
          ttsBlobCacheEnabled: isTtsBlobCacheEnabled(),
          passcodeEnabled,
          pluginLicenseEnabled: Boolean(
            process.env.IVOICE_PLUGIN_API_KEYS?.trim()
          ),
          pools: {
            gemini: getGeminiPoolHealth(),
            elevenlabs: getElevenLabsPoolHealth(),
          },
          ...(probe ? { probe } : {}),
        }
      : {}),
  };

  return NextResponse.json(payload, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
