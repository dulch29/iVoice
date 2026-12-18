import { NextResponse } from 'next/server';
import { z } from 'zod';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';
import { createRoom, RoomError } from '@/lib/multiplayer/room-store';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

const CreateRoomSchema = z.object({
  hostName: z.string().trim().min(1).max(24),
  storyId: z.string().trim().min(1).max(80).default('clubroom-404'),
  customBlueprint: StoryBlueprintSchema.optional(),
  enableSecretRoles: z.boolean().optional(),
});

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'rooms-create',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_ROOMS_CREATE', 20),
  });
  if (blocked) return blocked;

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 96 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = CreateRoomSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'ข้อมูลสำหรับสร้างห้องไม่ถูกต้อง', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const result = await createRoom(parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('[API /rooms POST] Error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถสร้างห้องได้ในขณะนี้' },
      { status: 500 }
    );
  }
}
