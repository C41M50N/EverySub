import { auth } from '@/features/auth/server';
import { isPublicOAuthAuthPath, isWellKnownDiscoveryPath } from '@/features/mcp/oauth-utils';

const WELL_KNOWN_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
  'Access-Control-Max-Age': '86400',
} as const;

const OAUTH_PROTOCOL_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, DPoP, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'WWW-Authenticate',
  'Access-Control-Max-Age': '86400',
} as const;

function withCorsHeaders(response: Response, corsHeaders: Record<string, string>): Response {
  const headers = new Headers(response.headers);

  for (const [key, value] of Object.entries(corsHeaders)) {
    headers.set(key, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleWellKnownRequest(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (!isWellKnownDiscoveryPath(pathname)) {
    return new Response('Not Found', { status: 404 });
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: WELL_KNOWN_CORS_HEADERS });
  }

  const response = await auth.handler(request);

  return withCorsHeaders(response, WELL_KNOWN_CORS_HEADERS);
}

export async function handleAuthRouteRequest(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const publicOAuth = isPublicOAuthAuthPath(pathname);

  if (request.method === 'OPTIONS') {
    if (!publicOAuth) {
      return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
    }

    return new Response(null, { status: 204, headers: OAUTH_PROTOCOL_CORS_HEADERS });
  }

  const response = await auth.handler(request);

  return publicOAuth ? withCorsHeaders(response, OAUTH_PROTOCOL_CORS_HEADERS) : response;
}
