import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractByokElevenLabsKey,
  runWithByokElevenLabsKey,
} from '@/lib/ai/elevenlabs-keys';
import {
  extractByokGeminiKey,
  runWithByokGeminiKey,
} from '@/lib/ai/gemini-keys';
import {
  MoodTypeSchema,
  SpeakerIdSchema,
  StoryThemeSchema,
} from '@/lib/ai/story-schema';
import { synthesizeSpeech, type TtsRequest } from '@/lib/ai/tts';
import { getEnvLimit, guardApiRequest, readJsonBodyWithLimit } from '@/lib/security/rate-limit';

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

const TtsBodySchema = z.object({
  storyId: z.string().trim().max(100).optional(),
  theme: StoryThemeSchema.optional(),
  customTheme: z.string().trim().max(80).optional(),
  text: z.string().min(1).max(500),
  spokenText: z.string().max(650).optional(),
  speaker: SpeakerIdSchema,
  mood: MoodTypeSchema,
  deliveryNote: z.string().max(180).default(''),
  voiceName: z.enum(ALLOWED_VOICE_NAMES).optional(),
  gender: z.enum(['male', 'female']).optional(),
  previousText: z.string().max(250).optional(),
  nextText: z.string().max(250).optional(),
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

    const ttsPayload: TtsRequest & {
      previousText?: string;
      nextText?: string;
    } = parsed.data;

    const byokElevenLabsKey = extractByokElevenLabsKey(request);
    const byokGeminiKey = extractByokGeminiKey(request);

    const result = await runWithByokElevenLabsKey(byokElevenLabsKey, () =>
      runWithByokGeminiKey(byokGeminiKey, () => synthesizeSpeech(ttsPayload))
    );
    if (!result) {
      return NextResponse.json(
        { fallback: true, provider: 'browser' },
        {
          headers: {
            'X-TTS-Provider': 'browser',
            'X-TTS-Fallback': 'true',
          },
        }
      );
    }

    return NextResponse.json(
      {
        fallback: false,
        audioBase64: result.audioBase64,
        mimeType: result.mimeType,
        provider: result.provider,
      },
      {
        headers: {
          'X-TTS-Provider': result.provider,
          'X-TTS-Fallback': 'false',
        },
      }
    );
  } catch (error) {
    console.warn('[API /voice/tts] Returning fallback:', error);
    return NextResponse.json(
      { fallback: true, provider: 'browser' },
      {
        headers: {
          'X-TTS-Provider': 'browser',
          'X-TTS-Fallback': 'true',
        },
      }
    );
  }
}
