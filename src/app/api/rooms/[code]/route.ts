import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  castSuspectVote,
  getRoom,
  leaveRoom,
  rematchRoom,
  resolveRoomTurn,
  RoomError,
  startRoom,
  toggleRoomReady,
} from '@/lib/multiplayer/room-store';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

export const maxDuration = 60;

const ROOM_POLL_HEADERS = {
  'Cache-Control': 'no-store, private, max-age=0',
  Vary: 'x-ivoice-player, x-ivoice-code',
};

const RoomControlSchema = z.object({
  action: z.enum(['start', 'ready', 'resolve', 'rematch', 'leave', 'vote']),
  playerId: z.string().trim().min(8).max(64).optional(),
  timeoutAction: z.string().trim().max(300).optional(),
  targetPublicId: z.string().trim().max(32).nullable().optional(),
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
    limit: getEnvLimit('IVOICE_RATE_LIMIT_ROOMS_POLL', 600),
  });
  if (blocked) return blocked;

  try {
    const { code } = await context.params;
    const playerId = request.headers.get('x-ivoice-player')?.trim() || null;

    const room = await getRoom(code, playerId);
    if (!room) {
      return NextResponse.json(
        { error: 'ไม่พบห้องนี้ หรือห้องหมดอายุแล้ว', code: 'ROOM_NOT_FOUND' },
        { status: 404, headers: ROOM_POLL_HEADERS }
      );
    }

    return NextResponse.json({ room }, { headers: ROOM_POLL_HEADERS });
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: ROOM_POLL_HEADERS }
      );
    }
    console.error('[API /rooms/[code] GET] Error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถโหลดข้อมูลห้องได้ในขณะนี้' },
      { status: 500, headers: ROOM_POLL_HEADERS }
    );
  }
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
      case 'ready': {
        const room = await toggleRoomReady(code, playerId);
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
      case 'vote': {
        const room = await castSuspectVote(
          code,
          playerId,
          parsed.data.targetPublicId ?? null
        );
        return NextResponse.json({ room });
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
