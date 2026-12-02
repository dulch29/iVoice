import { NextResponse } from 'next/server';
import { STORIES } from '@/stories/registry';

export async function GET() {
  return NextResponse.json({
    ok: true,
    llmConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    ttsConfigured: Boolean(
      process.env.ELEVENLABS_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim()
    ),
    passcodeEnabled: Boolean(process.env.IVOICE_ACCESS_CODE?.trim()),
    storiesCount: Object.keys(STORIES).length,
    timestamp: new Date().toISOString(),
  });
}
