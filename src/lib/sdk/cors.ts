import { NextResponse } from 'next/server';

export function getCorsHeaders(request: Request): Record<string, string> {
  const allowlistRaw = process.env.IVOICE_CORS_ORIGINS?.trim();
  const origin = request.headers.get('origin')?.trim() || '';

  let allowOrigin = '*';
  if (allowlistRaw && allowlistRaw !== '*') {
    const allowed = allowlistRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    allowOrigin = allowed.includes(origin) ? origin : allowed[0] ?? '*';
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, x-ivoice-code, x-api-key, x-ivoice-api-key, Authorization',
    'Access-Control-Expose-Headers': 'X-iVoice-Tenant, X-iVoice-Metered-Units',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
  };
}

export function withCors(request: Request, response: NextResponse): NextResponse {
  const headers = getCorsHeaders(request);
  for (const [k, v] of Object.entries(headers)) {
    response.headers.set(k, v);
  }
  return response;
}

export function handleCorsPreflight(request: Request): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

export function sdkJson(
  request: Request,
  body: unknown,
  status = 200
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: getCorsHeaders(request),
  });
}

export function sdkError(
  request: Request,
  status: number,
  code: string,
  message: string,
  details?: unknown
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    {
      status,
      headers: getCorsHeaders(request),
    }
  );
}
