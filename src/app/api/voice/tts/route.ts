import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MoodTypeSchema,
  SpeakerIdSchema,
} from '@/lib/ai/story-schema';
import { synthesizeSpeech } from '@/lib/ai/tts';
import { getEnvLimit, guardApiRequest, readJsonBodyWithLimit } from '@/lib/security/rate-limit';

const TtsBodySchema = z.object({
  storyId: z.string().optional(),
  text: z.string().min(1).max(1000),
  spokenText: z.string().max(1200).optional(),
  speaker: SpeakerIdSchema,
  mood: MoodTypeSchema,
  deliveryNote: z.string().default(''),
  voiceName: z.string().optional(),
  gender: z.enum(['male', 'female']).optional(),
});

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'tts',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_TTS', 80),
  });
  if (blocked) return blocked;

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 8 * 1024);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = TtsBodySchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid TTS payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const result = await synthesizeSpeech(parsed.data);
    if (!result) {
      return NextResponse.json({ fallback: true, provider: 'browser' });
    }

    return NextResponse.json({
      fallback: false,
      audioBase64: result.audioBase64,
      mimeType: result.mimeType,
      provider: result.provider,
    });
  } catch (error) {
    console.warn('[API /voice/tts] Returning fallback:', error);
    return NextResponse.json({ fallback: true, provider: 'browser' });
  }
}
