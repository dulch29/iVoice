import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateNextTurn } from '@/lib/ai/director';
import { extractByokElevenLabsKey } from '@/lib/ai/elevenlabs-keys';
import {
  extractByokGeminiKey,
  runWithByokGeminiKey,
} from '@/lib/ai/gemini-keys';
import { StoryBlueprintSchema, WorldStateSchema } from '@/lib/ai/story-schema';
import { prewarmFirstSegmentTts, prewarmSegmentTts } from '@/lib/ai/tts';
import { getEnvLimit, guardApiRequest, readJsonBodyWithLimit } from '@/lib/security/rate-limit';
import { DEFAULT_STORY_ID, getStoryById } from '@/stories/registry';
import type { GameState } from '@/stories/types';

export const maxDuration = 60;

const RequestSchema = z.object({
  storyId: z.string().default(DEFAULT_STORY_ID),
  playerInput: z.string().min(1).max(500),
  choiceIndex: z.number().int().min(0).max(10).optional(),
  previousRunMemory: z.string().max(240).optional(),
  pacingMode: z.enum(['standard', 'running']).optional(),
  customBlueprint: StoryBlueprintSchema.optional(),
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
    cluesFound: z.array(z.string().max(200)).max(40),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'director']),
          summary: z.string().max(1000),
        })
      )
      .max(60),
    worldState: WorldStateSchema.optional(),
    inkStateJson: z.string().max(16000).optional(),
    crisisCount: z.number().int().min(0).optional(),
    whisperCount: z.number().int().min(0).optional(),
    ended: z.boolean(),
    endingId: z.string().optional(),
    endingTitle: z.string().optional(),
    endingSummary: z.string().optional(),
    endingOutcome: z.enum(['good', 'neutral', 'bad']).optional(),
  }),
});

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'story',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_STORY', 30),
  });
  if (blocked) return blocked;

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 48 * 1024);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = RequestSchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid turn payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const {
      storyId,
      state,
      playerInput,
      choiceIndex,
      previousRunMemory,
      pacingMode,
      customBlueprint,
    } = parsed.data;

    const blueprint = getStoryById(storyId) ?? customBlueprint;
    if (!blueprint) {
      return NextResponse.json(
        { error: 'ไม่พบเรื่องราวที่เลือก' },
        { status: 404 }
      );
    }

    const normalizedState: GameState = {
      ...state,
      worldState: state.worldState ?? blueprint.initialWorldState,
    };

    const byokGeminiKey = extractByokGeminiKey(request);
    const byokElevenLabsKey = extractByokElevenLabsKey(request);
    const wantsStream = (request.headers.get('accept') ?? '').includes(
      'text/event-stream'
    );

    if (wantsStream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const sendEvent = (event: string, data: unknown) => {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            );
          };

          try {
            const turn = await runWithByokGeminiKey(byokGeminiKey, () =>
              generateNextTurn(
                blueprint,
                normalizedState,
                playerInput,
                choiceIndex,
                undefined,
                undefined,
                undefined,
                {
                  previousRunMemory,
                  pacingMode,
                  onFirstSegmentReady: (segment) => {
                    prewarmSegmentTts(blueprint, segment, {
                      byokElevenLabsKey,
                      byokGeminiKey,
                    });
                    sendEvent('segment0', { segment });
                  },
                }
              )
            );

            prewarmFirstSegmentTts(blueprint, turn, {
              byokElevenLabsKey,
              byokGeminiKey,
            });
            sendEvent('turn', turn);
          } catch (error) {
            console.error('[API /story/turn] Stream error:', error);
            sendEvent('error', { error: 'Failed to advance story turn' });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    const turn = await runWithByokGeminiKey(byokGeminiKey, () =>
      generateNextTurn(
        blueprint,
        normalizedState,
        playerInput,
        choiceIndex,
        undefined,
        undefined,
        undefined,
        {
          previousRunMemory,
          pacingMode,
          onFirstSegmentReady: (segment) => {
            prewarmSegmentTts(blueprint, segment, {
              byokElevenLabsKey,
              byokGeminiKey,
            });
          },
        }
      )
    );

    prewarmFirstSegmentTts(blueprint, turn, {
      byokElevenLabsKey,
      byokGeminiKey,
    });

    return NextResponse.json(turn);
  } catch (error) {
    console.error('[API /story/turn] Error:', error);
    return NextResponse.json(
      { error: 'Failed to advance story turn' },
      { status: 500 }
    );
  }
}
