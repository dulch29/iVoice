import { z } from 'zod';
import { generateNextTurn } from '@/lib/ai/director';
import { StoryBlueprintSchema, WorldStateSchema } from '@/lib/ai/story-schema';
import {
  handleCorsPreflight,
  sdkError,
  sdkJson,
  withCors,
} from '@/lib/sdk/cors';
import {
  applyHostContextToState,
  extractSdkGameEvents,
  formatHostContextPromptPrefix,
  HostContextSchema,
  SDK_VERSION,
} from '@/lib/sdk/protocol';
import {
  checkPluginLicenseGate,
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';
import { getStoryById } from '@/stories/registry';
import { applyTurnToGameState } from '@/stories/state';
import type { GameState } from '@/stories/types';

export const maxDuration = 60;

const TurnRequestSchema = z.object({
  storyId: z.string().trim().min(1).max(100),
  playerInput: z.string().trim().min(1).max(500),
  choiceIndex: z.number().int().min(0).max(10).optional(),
  customBlueprint: StoryBlueprintSchema.optional(),
  hostContext: HostContextSchema.optional(),
  playerNames: z.array(z.string().trim().min(1).max(24)).max(12).optional(),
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
    worldState: WorldStateSchema,
    inkStateJson: z.string().max(16000).optional(),
    crisisCount: z.number().int().min(0).optional(),
    whisperCount: z.number().int().min(0).optional(),
    ended: z.boolean(),
    endingId: z.string().optional(),
    endingTitle: z.string().optional(),
    endingSummary: z.string().optional(),
  }),
});

export async function OPTIONS(request: Request) {
  return handleCorsPreflight(request);
}

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'v1-turn',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_V1_TURN', 30),
  });
  if (blocked) return withCors(request, blocked);

  const license = checkPluginLicenseGate(request);
  if (!license.authorized && license.response) {
    return withCors(request, license.response);
  }

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 64 * 1024);
    if (!bodyResult.ok) return withCors(request, bodyResult.response);

    const parsed = TurnRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return sdkError(
        request,
        400,
        'VALIDATION_ERROR',
        'Invalid turn payload',
        parsed.error.issues
      );
    }

    const {
      storyId,
      playerInput,
      choiceIndex,
      customBlueprint,
      hostContext,
      playerNames,
      state,
    } = parsed.data;

    const blueprint = customBlueprint ?? getStoryById(storyId);
    if (!blueprint) {
      return sdkError(
        request,
        404,
        'STORY_NOT_FOUND',
        `Unknown storyId "${storyId}"`
      );
    }

    const prevState: GameState = applyHostContextToState(
      state as GameState,
      hostContext
    );
    const prefixedInput = `${formatHostContextPromptPrefix(hostContext)}${playerInput}`.slice(
      0,
      700
    );

    const turn = await generateNextTurn(
      blueprint,
      prevState,
      prefixedInput,
      choiceIndex,
      playerNames
    );
    const nextState = applyTurnToGameState(prevState, turn, playerInput);
    const events = extractSdkGameEvents(prevState, nextState, turn, blueprint);

    const response = sdkJson(request, {
      version: SDK_VERSION,
      state: nextState,
      turn,
      events,
    });
    response.headers.set('X-iVoice-Tenant', license.tenantId ?? 'dev-open');
    response.headers.set('X-iVoice-Metered-Units', '1');
    return response;
  } catch (error) {
    console.error('[API /v1/sessions/turn] Error:', error);
    return sdkError(
      request,
      500,
      'INTERNAL_ERROR',
      'Failed to resolve story turn'
    );
  }
}
