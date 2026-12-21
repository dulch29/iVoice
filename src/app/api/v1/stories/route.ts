import { handleCorsPreflight, sdkJson, withCors } from '@/lib/sdk/cors';
import { SDK_VERSION } from '@/lib/sdk/protocol';
import {
  checkPluginLicenseGate,
  checkRateLimit,
  getEnvLimit,
} from '@/lib/security/rate-limit';
import { STORIES } from '@/stories/registry';
import { NextResponse } from 'next/server';

export async function OPTIONS(request: Request) {
  return handleCorsPreflight(request);
}

export async function GET(request: Request) {
  const rl = checkRateLimit(request, {
    bucket: 'v1-stories',
    limit: getEnvLimit('IVOICE_RATE_LIMIT_V1_STORIES', 120),
  });
  if (!rl.allowed) {
    return withCors(
      request,
      NextResponse.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many requests. Please try again shortly.',
          },
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rl.retryAfterSec) },
        }
      )
    );
  }

  const license = checkPluginLicenseGate(request);
  if (!license.authorized && license.response) {
    return withCors(request, license.response);
  }

  const stories = Object.values(STORIES).map((bp) => ({
    id: bp.id,
    title: bp.title,
    subtitle: bp.subtitle,
    theme: bp.theme ?? 'classic-horror',
    goal: bp.goal ?? '',
    deadline: bp.deadline ?? '',
    ambience: bp.ambience ?? 'room',
    endingsCount: bp.endings.length,
    endings: bp.endings.map((e) => ({ id: e.id, title: e.title })),
    companionMode: bp.companionMode
      ? { enabled: bp.companionMode.enabled, name: bp.companionMode.name }
      : undefined,
    hasRealtimeMap: Boolean(bp.initialWorldState.sceneMap),
  }));

  const response = sdkJson(request, {
    version: SDK_VERSION,
    count: stories.length,
    stories,
  });
  response.headers.set('X-iVoice-Tenant', license.tenantId ?? 'dev-open');
  response.headers.set('X-iVoice-Metered-Units', '0');
  return response;
}
