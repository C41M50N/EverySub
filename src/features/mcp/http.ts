import { requireMcpAuth } from '@better-auth/mcp';
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
} from '@modelcontextprotocol/server';
import { and, desc, eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { auth } from '@/features/auth/server';
import { getAuthIssuer, getMcpResourceUrl, MCP_SCOPES, parseScopeParam } from '@/features/mcp/config';
import type { McpAuthContext } from '@/features/mcp/context';
import { createEverySubMcpServer } from '@/features/mcp/server';
import { getPlanLimits, MCP_PRO_MESSAGE, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import { oauthClient, oauthConsent } from '@/lib/db/auth-schema';

const MAX_MCP_REQUEST_BODY_BYTES = 128 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 120;

const MCP_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, DPoP, Accept, Last-Event-ID, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, MCP-Protocol-Version, MCP-Session-Id',
  'Access-Control-Max-Age': '86400',
} as const;

const authIssuer = getAuthIssuer(ENV.BETTER_AUTH_URL);
const mcpResource = getMcpResourceUrl(ENV.BETTER_AUTH_URL);
const resourceMetadataUrl = `${authIssuer}/.well-known/oauth-protected-resource/mcp`;
const configuredHostname = new URL(ENV.BETTER_AUTH_URL).hostname;
const isConfiguredLoopback =
  configuredHostname === 'localhost' || configuredHostname === '127.0.0.1' || configuredHostname === '[::1]';
const allowedHostnames = isConfiguredLoopback
  ? [...new Set([configuredHostname, ...localhostAllowedHostnames()])]
  : [configuredHostname];

const requestBuckets = new Map<string, number[]>();

function checkUserRateLimit(
  userId: string,
  nowMs = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const timestamps = (requestBuckets.get(userId) ?? []).filter((ts) => ts > cutoff);

  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    requestBuckets.set(userId, timestamps);
    const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + RATE_LIMIT_WINDOW_MS - nowMs) / 1000));

    return { allowed: false, retryAfterSec };
  }

  timestamps.push(nowMs);
  requestBuckets.set(userId, timestamps);

  // Prevent unbounded map growth across many inactive users.
  if (requestBuckets.size > 1_000) {
    for (const [key, entries] of requestBuckets) {
      if (entries.every((ts) => ts <= cutoff)) {
        requestBuckets.delete(key);
      }
    }
  }

  return { allowed: true };
}

function withMcpCors(response: Response): Response {
  const headers = new Headers(response.headers);

  for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) {
    headers.set(key, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonRpcErrorResponse(status: number, message: string, extraHeaders?: Record<string, string>): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message,
      },
      id: null,
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
    },
  );
}

const mcpHandler = createMcpHandler(
  ({ authInfo }) => {
    const extra = authInfo?.extra as { userId?: string; plan?: PlanTier } | undefined;

    if (!authInfo?.clientId || !extra?.userId || !extra?.plan) {
      throw new Error('MCP request missing verified auth context');
    }

    const ctx: McpAuthContext = {
      userId: extra.userId,
      clientId: authInfo.clientId,
      scopes: new Set(authInfo.scopes),
      plan: extra.plan,
    };

    return createEverySubMcpServer(ctx);
  },
  {
    maxRequestBodySize: MAX_MCP_REQUEST_BODY_BYTES,
    onerror: (error) => {
      console.error('[mcp:http]', error);
    },
  },
);

const protectedMcpHandler = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = typeof claims.sub === 'string' && claims.sub.length > 0 ? claims.sub : null;
    const clientId = typeof claims.azp === 'string' && claims.azp.length > 0 ? claims.azp : null;

    if (!userId || !clientId) {
      return jsonRpcErrorResponse(401, 'Unauthorized: invalid access token claims.', {
        'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadataUrl}"`,
      });
    }

    // Check active consent and client status so disconnecting or disabling a
    // client revokes access immediately rather than waiting for JWT expiry.
    const [activeGrant] = await db
      .select({
        consentScopes: oauthConsent.scopes,
        consentCreatedAt: oauthConsent.createdAt,
        clientDisabled: oauthClient.disabled,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
      .orderBy(desc(oauthConsent.updatedAt), desc(oauthConsent.createdAt))
      .limit(1);

    const tokenIssuedAtSec = typeof claims.iat === 'number' ? claims.iat : null;
    const consentCreatedAtSec = activeGrant?.consentCreatedAt
      ? Math.floor(activeGrant.consentCreatedAt.getTime() / 1000)
      : null;
    // Reject tokens issued before the current consent row was created so a
    // revoke-then-reconnect cycle cannot revive pre-revocation JWTs.
    const issuedBeforeCurrentConsent =
      tokenIssuedAtSec !== null && consentCreatedAtSec !== null && tokenIssuedAtSec < consentCreatedAtSec;

    if (!activeGrant || activeGrant.clientDisabled || issuedBeforeCurrentConsent) {
      return jsonRpcErrorResponse(401, 'Unauthorized: client access has been revoked.', {
        'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${resourceMetadataUrl}"`,
      });
    }

    const plan = await getUserPlan(userId, request.headers);

    if (!getPlanLimits(plan).mcpEnabled) {
      return jsonRpcErrorResponse(403, MCP_PRO_MESSAGE);
    }

    const consentedScopes = new Set(activeGrant.consentScopes);
    const scopes = parseScopeParam(typeof claims.scope === 'string' ? claims.scope : '').filter((scope) =>
      consentedScopes.has(scope),
    );

    if (!MCP_SCOPES.some((scope) => scopes.includes(scope))) {
      return jsonRpcErrorResponse(403, 'Forbidden: token lacks EverySub MCP scopes.', {
        'WWW-Authenticate': `Bearer error="insufficient_scope", scope="subscriptions:read", resource_metadata="${resourceMetadataUrl}"`,
      });
    }

    const rateLimit = checkUserRateLimit(userId);

    if (!rateLimit.allowed) {
      return jsonRpcErrorResponse(429, 'Too many MCP requests. Try again shortly.', {
        'Retry-After': String(rateLimit.retryAfterSec),
      });
    }

    const bearerToken = request.headers.get('authorization')?.replace(/^(?:Bearer|DPoP)\s+/i, '') ?? '';

    return mcpHandler.fetch(request, {
      authInfo: {
        token: bearerToken,
        clientId,
        scopes,
        expiresAt: typeof claims.exp === 'number' ? claims.exp : undefined,
        resource: new URL(mcpResource),
        resourceMetadataUrl,
        extra: { userId, plan },
      },
    });
  },
  {
    issuer: authIssuer,
    resource: mcpResource,
    challengeScopes: [...MCP_SCOPES],
  },
);

export async function handleMcpHttpRequest(request: Request): Promise<Response> {
  if (request.headers.has('host')) {
    const rejected = hostHeaderValidationResponse(request, allowedHostnames);

    if (rejected) {
      return withMcpCors(rejected);
    }
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }

  try {
    const response = await protectedMcpHandler(request);

    return withMcpCors(response);
  } catch (error) {
    console.error('[mcp:http]', error);

    return withMcpCors(jsonRpcErrorResponse(500, 'Internal server error.'));
  }
}
