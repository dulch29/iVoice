import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateNextTurn } from '@/lib/ai/director';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import type { GameState } from '@/stories/types';

const RequestSchema = z.object({
  storyId: z.string().default('clubroom-404'),
  playerInput: z.string().min(1).max(500),
  choiceIndex: z.number().int().min(0).max(10).optional(),
  state: z.object({
    storyId: z.string(),
    clockTime: z.string(),
    currentBeat: z.number(),
    turnCount: z.number(),
    tension: z.number(),
    trust: z.object({
      mint: z.number(),
      knight: z.number(),
    }),
    cluesFound: z.array(z.string()),
    history: z.array(
      z.object({
        role: z.enum(['user', 'director']),
        summary: z.string(),
      })
    ),
    inkStateJson: z.string().optional(),
    ended: z.boolean(),
    endingId: z.string().optional(),
    endingTitle: z.string().optional(),
    endingSummary: z.string().optional(),
  }),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = RequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid turn payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { state, playerInput, choiceIndex } = parsed.data;
    const turn = await generateNextTurn(
      CLUBROOM_404_BLUEPRINT,
      state as GameState,
      playerInput,
      choiceIndex
    );

    return NextResponse.json(turn);
  } catch (error) {
    console.error('[API /story/turn] Error:', error);
    return NextResponse.json(
      { error: 'Failed to advance story turn' },
      { status: 500 }
    );
  }
}
