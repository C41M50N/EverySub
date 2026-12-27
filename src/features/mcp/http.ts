import { requireMcpAuth } from '@better-auth/mcp';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { and, eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { auth } from '@/features/auth/server';
import { getAuthIssuer, getMcpResourceUrl, MCP_SCOPES, parseScopeParam } from '@/features/mcp/config';
import type { McpAuthContext } from '@/features/mcp/context';
import { createEverySubMcpServer } from '@/features/mcp/server';
import { getPlanLimits, MCP_PRO_MESSAGE, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import { oauthConsent } from '@/lib/db/auth-schema';

const MAX_MCP_REQUEST_BODY_BYTES = 128 * 1024;

const MCP_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, DPoP, Accept, MCP-Protocol-Version, MCP-Session-Id',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, MCP-Protocol-Version, MCP-Session-Id',
  'Access-Control-Max-Age': '86400',
} as const;

const authIssuer = getAuthIssuer(ENV.BETTER_AUTH_URL);
const mcpResource = getMcpResourceUrl(ENV.BETTER_AUTH_URL);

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
  },
);

const protectedMcpHandler = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = typeof claims.sub === 'string' && claims.sub.length > 0 ? claims.sub : null;
    const clientId = typeof claims.azp === 'string' && claims.azp.length > 0 ? claims.azp : null;

    if (!userId || !clientId) {
      return jsonRpcErrorResponse(401, 'Unauthorized: invalid access token claims.', {
        'WWW-Authenticate': `Bearer resource_metadata="${authIssuer}/.well-known/oauth-protected-resource/mcp"`,
      });
    }

    // Check active consent so disconnecting a client or narrowing scopes takes
    // effect immediately rather than waiting for the access token JWT to expire.
    const [consent] = await db
      .select({ id: oauthConsent.id, scopes: oauthConsent.scopes })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
      .limit(1);

    if (!consent) {
      return jsonRpcErrorResponse(401, 'Unauthorized: client access has been revoked.', {
        'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${authIssuer}/.well-known/oauth-protected-resource/mcp"`,
      });
    }

    const plan = await getUserPlan(userId, request.headers);

    if (!getPlanLimits(plan).mcpEnabled) {
      return jsonRpcErrorResponse(403, MCP_PRO_MESSAGE);
    }

    const consentedScopes = new Set(consent.scopes);
    const scopes = parseScopeParam(typeof claims.scope === 'string' ? claims.scope : '').filter((scope) =>
      consentedScopes.has(scope),
    );
    const bearerToken = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';

    return mcpHandler.fetch(request, {
      authInfo: {
        token: bearerToken,
        clientId,
        scopes,
        expiresAt: typeof claims.exp === 'number' ? claims.exp : undefined,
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
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }

  const response = await protectedMcpHandler(request);

  return withMcpCors(response);
}
