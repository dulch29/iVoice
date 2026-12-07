import { NextResponse } from 'next/server';
import { getGeminiKeyCount } from '@/lib/ai/gemini-keys';
import { STORIES } from '@/stories/registry';

export async function GET() {
  const geminiKeysCount = getGeminiKeyCount();
  const localAiConfigured = Boolean(process.env.IVOICE_OPENAI_BASE_URL?.trim());
  const elevenLabsConfigured = Boolean(process.env.ELEVENLABS_API_KEY?.trim());

  return NextResponse.json({
    ok: true,
    llmConfigured: localAiConfigured || geminiKeysCount > 0,
    ttsConfigured: elevenLabsConfigured || geminiKeysCount > 0,
    localAiConfigured,
    geminiKeysCount,
    passcodeEnabled: Boolean(process.env.IVOICE_ACCESS_CODE?.trim()),
    storiesCount: Object.keys(STORIES).length,
    timestamp: new Date().toISOString(),
  });
}
