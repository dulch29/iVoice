import { NextResponse } from 'next/server';
import {
  extractByokGeminiKey,
  runWithByokGeminiKey,
} from '@/lib/ai/gemini-keys';
import {
  generateStoryRecap,
  StoryRecapInputSchema,
} from '@/lib/ai/recap-generator';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

export const maxDuration = 45;

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'recap',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_RECAP', 15),
  });
  if (blocked) return blocked;

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 64 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = StoryRecapInputSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid recap payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const byokGeminiKey = extractByokGeminiKey(request);
    const recap = await runWithByokGeminiKey(byokGeminiKey, () =>
      generateStoryRecap(parsed.data)
    );
    return NextResponse.json(recap);
  } catch (error) {
    console.error('[API /story/recap] Error:', error);
    return NextResponse.json(
      { error: 'Failed to generate story recap' },
      { status: 500 }
    );
  }
}
