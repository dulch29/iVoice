import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateCustomEpisode } from '@/lib/ai/episode-generator';
import {
  extractByokGeminiKey,
  runWithByokGeminiKey,
} from '@/lib/ai/gemini-keys';
import { StoryThemeSchema } from '@/lib/ai/story-schema';
import { getEnvLimit, guardApiRequest, readJsonBodyWithLimit } from '@/lib/security/rate-limit';

export const maxDuration = 60;

const GenerateRequestSchema = z.object({
  prompt: z.string().trim().min(2).max(4000),
  theme: StoryThemeSchema.optional(),
  customTheme: z.string().trim().max(80).optional(),
  durationMinutes: z
    .union([z.literal(5), z.literal(10), z.literal(15), z.literal(20)])
    .optional(),
  mintName: z.string().trim().max(40).optional(),
  knightName: z.string().trim().max(40).optional(),
  startingInventory: z.array(z.string().trim().min(1).max(60)).max(6).optional(),
  specialRule: z.string().trim().max(240).optional(),
  enableCompanion: z.boolean().optional(),
  companionName: z.string().trim().max(40).optional(),
});

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'generate',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_GENERATE', 30),
  });
  if (blocked) return blocked;

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 24 * 1024);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = GenerateRequestSchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'กรุณาระบุธีมเรื่องอย่างน้อย 2 ตัวอักษร' },
        { status: 400 }
      );
    }

    const byokGeminiKey = extractByokGeminiKey(request);
    const result = await runWithByokGeminiKey(byokGeminiKey, () =>
      generateCustomEpisode(parsed.data)
    );
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /story/generate] Error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถสร้างเรื่องใหม่ได้ในขณะนี้' },
      { status: 500 }
    );
  }
}
