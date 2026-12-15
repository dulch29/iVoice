import {
  generateStoryRecap,
  StoryRecapInputSchema,
} from '@/lib/ai/recap-generator';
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

export const maxDuration = 45;

export async function OPTIONS(request: Request) {
  return handleCorsPreflight(request);
}

export async function POST(request: Request) {
  const blocked = guardApiRequest(request, {
    bucket: 'v1-recap',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_V1_RECAP', 20),
  });
  if (blocked) return withCors(request, blocked);

  const license = checkPluginLicenseGate(request);
  if (!license.authorized && license.response) {
    return withCors(request, license.response);
  }

  try {
    const bodyResult = await readJsonBodyWithLimit(request, 64 * 1024);
    if (!bodyResult.ok) return withCors(request, bodyResult.response);

    const parsed = StoryRecapInputSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return sdkError(
        request,
        400,
        'VALIDATION_ERROR',
        'Invalid recap payload',
        parsed.error.issues
      );
    }

    const recap = await generateStoryRecap(parsed.data);
    const response = sdkJson(request, {
      version: SDK_VERSION,
      recap,
    });
    response.headers.set('X-iVoice-Tenant', license.tenantId ?? 'dev-open');
    response.headers.set('X-iVoice-Metered-Units', '1');
    return response;
  } catch (error) {
    console.error('[API /v1/sessions/recap] Error:', error);
    return sdkError(
      request,
      500,
      'INTERNAL_ERROR',
      'Failed to generate story recap'
    );
  }
}
