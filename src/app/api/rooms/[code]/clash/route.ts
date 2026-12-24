import { NextResponse } from 'next/server';
import { z } from 'zod';
import { RoomError, submitClashAction } from '@/lib/multiplayer/room-store';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

export const maxDuration = 60;

const ClashActionSchema = z.object({
  clashId: z.string().trim().min(1).max(80),
  stance: z.enum(['rush', 'stealth', 'trap']),
  actionText: z.string().trim().min(1).max(120),
  usedItem: z.string().trim().min(1).max(80).optional(),
  playerId: z.string().trim().min(8).max(64).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const blocked = guardApiRequest(request, {
    bucket: 'rooms-clash',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_ROOMS_CLASH', 60),
  });
  if (blocked) return blocked;

  try {
    const { code } = await context.params;
    const bodyResult = await readJsonBodyWithLimit(request, 8 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = ClashActionSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'ข้อมูลการส่งท่าปะทะไม่ถูกต้องหรือยาวเกินกำหนด',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const playerId =
      parsed.data.playerId?.trim() ||
      request.headers.get('x-ivoice-player')?.trim() ||
      '';
    if (!playerId) {
      return NextResponse.json(
        { error: 'ไม่พบตัวตนผู้เล่น', code: 'MISSING_PLAYER_ID' },
        { status: 401 }
      );
    }

    const result = await submitClashAction(code, playerId, {
      clashId: parsed.data.clashId,
      stance: parsed.data.stance,
      actionText: parsed.data.actionText,
      usedItem: parsed.data.usedItem,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('[API /rooms/[code]/clash POST] Error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถส่งท่าปะทะได้' },
      { status: 500 }
    );
  }
}
