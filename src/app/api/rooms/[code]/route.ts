import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  castSuspectVote,
  getRoom,
  leaveRoom,
  openPvpClash,
  rematchRoom,
  resolveRoomTurn,
  RoomError,
  selectCastMember,
  startRoom,
  submitClashAction,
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
  action: z.enum([
    'start',
    'ready',
    'resolve',
    'rematch',
    'leave',
    'vote',
    'select_cast',
    'open_clash',
    'clash_action',
  ]),
  playerId: z.string().trim().min(8).max(64).optional(),
  timeoutAction: z.string().trim().max(300).optional(),
  targetPublicId: z.string().trim().max(32).nullable().optional(),
  castId: z.string().trim().min(1).max(64).optional(),
  nodeId: z.string().trim().min(1).max(64).optional(),
  participants: z.array(z.string().trim().min(1).max(64)).min(2).max(6).optional(),
  clashId: z.string().trim().min(1).max(80).optional(),
  stance: z.enum(['rush', 'stealth', 'trap']).optional(),
  actionText: z.string().trim().min(1).max(120).optional(),
  usedItem: z.string().trim().min(1).max(80).optional(),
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
          zoneNodeId: parsed.data.nodeId,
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
      case 'select_cast': {
        if (!parsed.data.castId) {
          return NextResponse.json(
            { error: 'กรุณาระบุตัวละครที่ต้องการเลือก', code: 'MISSING_CAST_ID' },
            { status: 400 }
          );
        }
        const room = await selectCastMember(code, playerId, parsed.data.castId);
        return NextResponse.json({ room });
      }
      case 'open_clash': {
        if (!parsed.data.nodeId || !parsed.data.participants) {
          return NextResponse.json(
            { error: 'ต้องระบุโซนและผู้ปะทะอย่างน้อย 2 ตัวละคร', code: 'INVALID_CLASH' },
            { status: 400 }
          );
        }
        const result = await openPvpClash(code, playerId, {
          nodeId: parsed.data.nodeId,
          participants: parsed.data.participants,
          clashId: parsed.data.clashId,
        });
        return NextResponse.json(result);
      }
      case 'clash_action': {
        if (
          !parsed.data.clashId ||
          !parsed.data.stance ||
          !parsed.data.actionText
        ) {
          return NextResponse.json(
            { error: 'ข้อมูลการส่งท่าปะทะไม่ครบถ้วน', code: 'INVALID_CLASH_ACTION' },
            { status: 400 }
          );
        }
        const result = await submitClashAction(code, playerId, {
          clashId: parsed.data.clashId,
          stance: parsed.data.stance,
          actionText: parsed.data.actionText,
          usedItem: parsed.data.usedItem,
        });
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
