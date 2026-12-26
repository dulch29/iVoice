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
import { normalizeAudioMimeType, transcribeSpeech } from '@/lib/ai/stt';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

export const maxDuration = 30;

const MAX_STT_BODY_BYTES = 6 * 1024 * 1024;
const MAX_AUDIO_BASE64_LENGTH = 5_500_000;

const ContextHintsSchema = z
  .object({
    storyTitle: z.string().trim().max(120).optional(),
    location: z.string().trim().max(120).optional(),
    castNames: z.array(z.string().trim().max(60)).max(12).optional(),
    items: z.array(z.string().trim().max(60)).max(12).optional(),
    choices: z.array(z.string().trim().max(120)).max(6).optional(),
    recentLine: z.string().trim().max(240).optional(),
  })
  .optional();

const SttBodySchema = z.object({
  audioBase64: z.string().min(1).max(MAX_AUDIO_BASE64_LENGTH),
  mimeType: z.string().trim().min(1).max(120),
  language: z.string().trim().max(24).optional(),
  contextHints: ContextHintsSchema,
});

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'stt',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_STT', 60),
  });
  if (blocked) return blocked;

  try {
    const bodyResult = await readJsonBodyWithLimit(request, MAX_STT_BODY_BYTES);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = SttBodySchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid STT payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const normalizedMime = normalizeAudioMimeType(parsed.data.mimeType);
    if (!normalizedMime) {
      return NextResponse.json(
        { error: 'Unsupported audio MIME type', code: 'unsupported_mime' },
        { status: 400 }
      );
    }

    const byokElevenLabsKey = extractByokElevenLabsKey(request);
    const byokGeminiKey = extractByokGeminiKey(request);

    const result = await runWithByokElevenLabsKey(byokElevenLabsKey, () =>
      runWithByokGeminiKey(byokGeminiKey, () =>
        transcribeSpeech({
          audioBase64: parsed.data.audioBase64,
          mimeType: normalizedMime,
          language: parsed.data.language,
          contextHints: parsed.data.contextHints,
        })
      )
    );

    if (!result) {
      return NextResponse.json(
        {
          error: 'Speech-to-text service is currently unavailable',
          code: 'stt_unavailable',
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        transcript: result.transcript,
        provider: result.provider,
      },
      {
        headers: {
          'X-STT-Provider': result.provider,
        },
      }
    );
  } catch (error) {
    console.warn('[API /voice/stt] Failed:', error);
    return NextResponse.json(
      { error: 'Failed to transcribe audio', code: 'stt_failed' },
      { status: 500 }
    );
  }
}
