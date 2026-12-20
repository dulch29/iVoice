import { z } from 'zod';
import { generateCustomEpisode } from '@/lib/ai/episode-generator';
import {
  extractByokGeminiKey,
  runWithByokGeminiKey,
} from '@/lib/ai/gemini-keys';
import { StoryThemeSchema } from '@/lib/ai/story-schema';
import {
  handleCorsPreflight,
  sdkError,
  sdkJson,
  withCors,
} from '@/lib/sdk/cors';
import { SDK_VERSION } from '@/lib/sdk/protocol';
import {
  checkPluginLicenseGate,
  getEnvLimit,
  guardApiRequest,
  readJsonBodyWithLimit,
} from '@/lib/security/rate-limit';

export const maxDuration = 60;

const GenerateStorySchema = z.object({
  prompt: z.string().trim().min(2).max(4000),
  theme: StoryThemeSchema.optional(),
  customTheme: z.string().trim().max(80).optional(),
  durationMinutes: z
    .union([z.literal(5), z.literal(10), z.literal(15), z.literal(20)])
    .optional(),
  mintName: z.string().trim().max(40).optional(),
  knightName: z.string().trim().max(40).optional(),
  startingInventory: z
    .array(z.string().trim().min(1).max(60))
    .max(6)
    .optional(),
  specialRule: z.string().trim().max(240).optional(),
  enableCompanion: z.boolean().optional(),
  companionName: z.string().trim().max(40).optional(),
});

export async function OPTIONS(request: Request) {
  return handleCorsPreflight(request);
}

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'v1-generate',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_V1_GENERATE', 20),
  });
  if (blocked) return withCors(request, blocked);

  const license = checkPluginLicenseGate(request);
  if (!license.authorized && license.response) {
    return withCors(request, license.response);
  }

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 24 * 1024);
    if (!bodyResult.ok) return withCors(request, bodyResult.response);

    const parsed = GenerateStorySchema.safeParse(bodyResult.data ?? {});
    if (!parsed.success) {
      return sdkError(
        request,
        400,
        'VALIDATION_ERROR',
        'Invalid custom story generation payload',
        parsed.error.issues
      );
    }

    const byokGeminiKey = extractByokGeminiKey(request);
    const result = await runWithByokGeminiKey(byokGeminiKey, () =>
      generateCustomEpisode(parsed.data)
    );

    const response = sdkJson(request, {
      version: SDK_VERSION,
      ...result,
    });
    response.headers.set('X-iVoice-Tenant', license.tenantId ?? 'dev-open');
    response.headers.set('X-iVoice-Metered-Units', '1');
    return response;
  } catch (error) {
    console.error('[API /v1/stories/generate] Error:', error);
    return sdkError(
      request,
      500,
      'INTERNAL_ERROR',
      'Failed to generate custom story'
    );
  }
}
