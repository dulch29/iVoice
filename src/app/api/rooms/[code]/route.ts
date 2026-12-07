import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getRoom,
  leaveRoom,
  rematchRoom,
  resolveRoomTurn,
  RoomError,
  startRoom,
} from '@/lib/multiplayer/room-store';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

const RoomControlSchema = z.object({
  action: z.enum(['start', 'resolve', 'rematch', 'leave']),
  playerId: z.string().trim().min(8).max(64).optional(),
  timeoutAction: z.string().trim().max(300).optional(),
});

function extractPlayerId(request: Request, bodyPlayerId?: string): string {
  const fromHeader = request.headers.get('x-ivoice-player')?.trim();
  return bodyPlayerId?.trim() || fromHeader || '';
}

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const blocked = guardApiRequest(request, {
    bucket: 'rooms-poll',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_ROOMS_POLL', 240),
  });
  if (blocked) return blocked;

  const { code } = await context.params;
  const playerId = request.headers.get('x-ivoice-player')?.trim() || null;

  const room = await getRoom(code, playerId);
  if (!room) {
    return NextResponse.json(
      { error: 'ไม่พบห้องนี้ หรือห้องหมดอายุแล้ว', code: 'ROOM_NOT_FOUND' },
      { status: 404 }
    );
  }

  return NextResponse.json({ room });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const blocked = guardApiRequest(request, {
    bucket: 'rooms-control',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_ROOMS_CONTROL', 40),
  });
  if (blocked) return blocked;

  try {
    const { code } = await context.params;
    const bodyResult = await readJsonBodyWithLimit(request, 8 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = RoomControlSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'คำสั่งควบคุมห้องไม่ถูกต้อง', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const playerId = extractPlayerId(request, parsed.data.playerId);
    if (!playerId) {
      return NextResponse.json(
        { error: 'ไม่พบตัวตนผู้เล่น', code: 'MISSING_PLAYER_ID' },
        { status: 401 }
      );
    }

    switch (parsed.data.action) {
      case 'start': {
        const room = await startRoom(code, playerId);
        return NextResponse.json({ room });
      }
      case 'resolve': {
        const room = await resolveRoomTurn(code, playerId, {
          force: true,
          timeoutAction: parsed.data.timeoutAction,
        });
        return NextResponse.json({ room });
      }
      case 'rematch': {
        const room = await rematchRoom(code, playerId);
        return NextResponse.json({ room });
      }
      case 'leave': {
        const result = await leaveRoom(code, playerId);
        return NextResponse.json(result);
      }
    }
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('[API /rooms/[code] POST] Error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถอัปเดตสถานะห้องได้' },
      { status: 500 }
    );
  }
}
