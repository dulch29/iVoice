import { z } from 'zod';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';
import {
  handleCorsPreflight,
  sdkError,
  sdkJson,
  withCors,
} from '@/lib/sdk/cors';
import {
  applyHostContextToState,
  HostContextSchema,
  SDK_VERSION,
} from '@/lib/sdk/protocol';
import {
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';
import { getStoryById, getStoryOrDefault } from '@/stories/registry';
import { createGameState } from '@/stories/state';

const StartSessionSchema = z.object({
  storyId: z.string().trim().min(1).max(100).optional(),
  customBlueprint: StoryBlueprintSchema.optional(),
  hostContext: HostContextSchema.optional(),
});

export async function OPTIONS(request: Request) {
  return handleCorsPreflight(request);
}

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'v1-start',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_V1_START', 40),
  });
  if (blocked) return withCors(request, blocked);

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 64 * 1024);
    if (!bodyResult.ok) return withCors(request, bodyResult.response);

    const parsed = StartSessionSchema.safeParse(bodyResult.data ?? {});
    if (!parsed.success) {
      return sdkError(
        request,
        400,
        'VALIDATION_ERROR',
        'Invalid session start payload',
        parsed.error.issues
      );
    }

    const { storyId, customBlueprint, hostContext } = parsed.data;
    const blueprint = customBlueprint
      ? customBlueprint
      : storyId
        ? getStoryById(storyId)
        : getStoryOrDefault('rubber-plantation');

    if (!blueprint) {
      return sdkError(
        request,
        404,
        'STORY_NOT_FOUND',
        `Unknown storyId "${storyId}"`
      );
    }

    const initialState = applyHostContextToState(
      createGameState(blueprint),
      hostContext
    );

    return sdkJson(request, {
      version: SDK_VERSION,
      story: {
        id: blueprint.id,
        title: blueprint.title,
        subtitle: blueprint.subtitle,
        theme: blueprint.theme ?? 'classic-horror',
        goal: blueprint.goal ?? '',
        deadline: blueprint.deadline ?? '',
        ambience: blueprint.ambience ?? 'room',
        hasRealtimeMap: Boolean(blueprint.initialWorldState.sceneMap),
        companionName: blueprint.companionMode?.enabled
          ? blueprint.companionMode.name
          : undefined,
      },
      state: initialState,
      turn: blueprint.openingTurn,
      events: [
        {
          type: 'SESSION_STARTED' as const,
          storyId: blueprint.id,
          title: blueprint.title,
        },
      ],
    });
  } catch (error) {
    console.error('[API /v1/sessions/start] Error:', error);
    return sdkError(
      request,
      500,
      'INTERNAL_ERROR',
      'Failed to start story session'
    );
  }
}
