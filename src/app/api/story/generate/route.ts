import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateCustomEpisode } from '@/lib/ai/episode-generator';
import { getEnvLimit, guardApiRequest, readJsonBodyWithLimit } from '@/lib/security/rate-limit';

export const maxDuration = 60;

const GenerateRequestSchema = z.object({
  prompt: z.string().trim().min(2).max(300),
});

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'generate',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_GENERATE', 10),
  });
  if (blocked) return blocked;

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 4 * 1024);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = GenerateRequestSchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'กรุณาระบุธีมเรื่องอย่างน้อย 2 ตัวอักษร' },
        { status: 400 }
      );
    }

    const result = await generateCustomEpisode(parsed.data.prompt);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /story/generate] Error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถสร้างเรื่องใหม่ได้ในขณะนี้' },
      { status: 500 }
    );
  }
}
