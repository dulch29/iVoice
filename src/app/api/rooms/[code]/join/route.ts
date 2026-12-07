import { NextResponse } from 'next/server';
import { z } from 'zod';
import { joinRoom, RoomError } from '@/lib/multiplayer/room-store';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

const JoinRoomSchema = z.object({
  playerName: z.string().trim().min(1).max(24),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const blocked = guardApiRequest(request, {
    bucket: 'rooms-join',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_ROOMS_JOIN', 30),
  });
  if (blocked) return blocked;

  try {
    const { code } = await context.params;
    const bodyResult = await readJsonBodyWithLimit(request, 4 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = JoinRoomSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'กรุณาใส่ชื่อเล่นของคุณ', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const result = await joinRoom(code, parsed.data.playerName);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('[API /rooms/[code]/join POST] Error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถเข้าร่วมห้องได้' },
      { status: 500 }
    );
  }
}
