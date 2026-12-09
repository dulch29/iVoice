import { connection, NextResponse } from 'next/server';
import { getElevenLabsKeyCount } from '@/lib/ai/elevenlabs-keys';
import { getGeminiKeyCount } from '@/lib/ai/gemini-keys';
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
        }
      : {}),
  };

  return NextResponse.json(payload, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
