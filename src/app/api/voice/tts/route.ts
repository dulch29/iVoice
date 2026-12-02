import { NextResponse } from 'next/server';
import { z } from 'zod';
import { synthesizeSpeech } from '@/lib/ai/tts';

const TtsBodySchema = z.object({
  text: z.string().min(1).max(1000),
  spokenText: z.string().max(1200).optional(),
  speaker: z.enum(['narrator', 'mint', 'knight', 'tape']),
  mood: z.enum(['eerie', 'tense', 'panic', 'whisper', 'revelation', 'calm']),
  deliveryNote: z.string().default(''),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = TtsBodySchema.safeParse(body);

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
