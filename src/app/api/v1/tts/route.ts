import { z } from 'zod';
import { MoodTypeSchema, SpeakerIdSchema } from '@/lib/ai/story-schema';
import { synthesizeSpeech, type TtsRequest } from '@/lib/ai/tts';
import {
  handleCorsPreflight,
  sdkError,
  sdkJson,
  withCors,
} from '@/lib/sdk/cors';
import { SDK_VERSION } from '@/lib/sdk/protocol';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

export const maxDuration = 60;

const ALLOWED_VOICE_NAMES = [
  'Charon',
  'Aoede',
  'Fenrir',
  'Kore',
  'Puck',
  'Leda',
  'Orus',
  'Zephyr',
  'Sulafat',
  'Achernar',
  'Gacrux',
  'Enceladus',
] as const;

const V1TtsBodySchema = z.object({
  storyId: z.string().trim().max(100).optional(),
  text: z.string().min(1).max(500),
  spokenText: z.string().max(650).optional(),
  speaker: SpeakerIdSchema.default('narrator'),
  mood: MoodTypeSchema.default('tense'),
  deliveryNote: z.string().max(180).default(''),
  voiceName: z.enum(ALLOWED_VOICE_NAMES).optional(),
  gender: z.enum(['male', 'female']).optional(),
});

export async function OPTIONS(request: Request) {
  return handleCorsPreflight(request);
}

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'v1-tts',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_V1_TTS', 80),
  });
  if (blocked) return withCors(request, blocked);

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 8 * 1024);
    if (!bodyResult.ok) return withCors(request, bodyResult.response);

    const parsed = V1TtsBodySchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return sdkError(
        request,
        400,
        'VALIDATION_ERROR',
        'Invalid TTS payload',
        parsed.error.issues
      );
    }

    const result = await synthesizeSpeech(parsed.data as TtsRequest);
    return sdkJson(request, {
      version: SDK_VERSION,
      ...result,
    });
  } catch (error) {
    console.error('[API /v1/tts] Error:', error);
    return sdkError(
      request,
      500,
      'INTERNAL_ERROR',
      'Failed to synthesize speech'
    );
  }
}
