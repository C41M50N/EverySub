import { auth } from '@/features/auth/server';
import { MCP_PATH } from '@/features/mcp/config';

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

const WELL_KNOWN_DISCOVERY_PATHS = new Set([
  '/.well-known/oauth-protected-resource',
  `/.well-known/oauth-protected-resource${MCP_PATH}`,
  '/.well-known/oauth-authorization-server',
  '/.well-known/openid-configuration',
]);

// Only public OAuth protocol endpoints receive wildcard CORS; cookie-backed
// session and consent routes must stay same-origin.
const PUBLIC_OAUTH_AUTH_PATHS = new Set([
  '/api/auth/jwks',
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/register',
  '/api/auth/oauth2/revoke',
  '/api/auth/oauth2/introspect',
  '/api/auth/oauth2/userinfo',
]);

function normalizePathname(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function isWellKnownDiscoveryPath(pathname: string): boolean {
  return WELL_KNOWN_DISCOVERY_PATHS.has(normalizePathname(pathname));
}

export function isPublicOAuthAuthPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);

  return PUBLIC_OAUTH_AUTH_PATHS.has(normalized) || normalized.startsWith('/api/auth/.well-known/');
}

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
      return new Response(null, { status: 405, headers: { Allow: 'GET, POST, DELETE' } });
    }

    return new Response(null, { status: 204, headers: OAUTH_PROTOCOL_CORS_HEADERS });
  }

  const response = await auth.handler(request);

  return publicOAuth ? withCorsHeaders(response, OAUTH_PROTOCOL_CORS_HEADERS) : response;
}
