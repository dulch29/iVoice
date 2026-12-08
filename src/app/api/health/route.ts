import { NextResponse } from 'next/server';
import { getElevenLabsKeyCount } from '@/lib/ai/elevenlabs-keys';
import { getGeminiKeyCount } from '@/lib/ai/gemini-keys';
import {
  getTtsRoutingMode,
  isAzureTtsConfigured,
  isOpenAiTtsConfigured,
} from '@/lib/ai/tts';
import { isTtsBlobCacheEnabled } from '@/lib/ai/tts-cache';
import { STORIES } from '@/stories/registry';

export async function GET() {
  const geminiKeysCount = getGeminiKeyCount();
  const elevenLabsKeysCount = getElevenLabsKeyCount();
  const openaiTtsConfigured = isOpenAiTtsConfigured();
  const azureTtsConfigured = isAzureTtsConfigured();
  const localAiConfigured = Boolean(process.env.IVOICE_OPENAI_BASE_URL?.trim());

  return NextResponse.json({
    ok: true,
    llmConfigured: localAiConfigured || geminiKeysCount > 0,
    ttsConfigured:
      elevenLabsKeysCount > 0 ||
      geminiKeysCount > 0 ||
      openaiTtsConfigured ||
      azureTtsConfigured,
    localAiConfigured,
    geminiKeysCount,
    elevenLabsKeysCount,
    openaiTtsConfigured,
    azureTtsConfigured,
    ttsRoutingMode: getTtsRoutingMode(),
    ttsBlobCacheEnabled: isTtsBlobCacheEnabled(),
    passcodeEnabled: Boolean(process.env.IVOICE_ACCESS_CODE?.trim()),
    storiesCount: Object.keys(STORIES).length,
    timestamp: new Date().toISOString(),
  });
}
