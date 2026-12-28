import { createHash } from 'node:crypto';

import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp } from '@better-auth/mcp';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { tanstackStartCookies } from 'better-auth/tanstack-start';
import { eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { getAuthIssuer, getMcpResourceUrl, MCP_OAUTH_SCOPES } from '@/features/mcp/config';
import {
  getActiveConsentForClient,
  isCredentialIssuedBeforeConsent,
  isJwtIssuedBeforeConsent,
} from '@/features/mcp/grants';
import { getPlanLimits, MCP_PRO_MESSAGE } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import * as authSchema from '@/lib/db/auth-schema';

const authIssuer = getAuthIssuer(ENV.BETTER_AUTH_URL);
const mcpResource = getMcpResourceUrl(ENV.BETTER_AUTH_URL);

function hashStoredOAuthToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

function appendPromptValue(existing: unknown, value: string): string {
  const tokens = typeof existing === 'string' ? existing.split(/\s+/).filter(Boolean) : [];

  if (!tokens.includes(value)) {
    tokens.push(value);
  }

  return tokens.join(' ');
}

function hasPromptValue(existing: unknown, value: string): boolean {
  return typeof existing === 'string' && existing.split(/\s+/).includes(value);
}

async function assertMcpPlanEnabled(userId: string, headers: Headers | undefined): Promise<void> {
  const plan = await getUserPlan(userId, headers);

  if (!getPlanLimits(plan).mcpEnabled) {
    throw new APIError('FORBIDDEN', {
      error: 'access_denied',
      error_description: MCP_PRO_MESSAGE,
      message: MCP_PRO_MESSAGE,
    });
  }
}

type ResolvedTokenGrant = {
  grantType: 'refresh_token' | 'authorization_code';
  userId: string;
  clientId: string;
  createdAt: Date | null;
  refreshTokenId?: string;
};

async function resolveTokenGrant(body: Record<string, unknown>): Promise<ResolvedTokenGrant | null> {
  if (body.grant_type === 'refresh_token' && typeof body.refresh_token === 'string' && body.refresh_token.length > 0) {
    const [row] = await db
      .select({
        id: authSchema.oauthRefreshToken.id,
        userId: authSchema.oauthRefreshToken.userId,
        clientId: authSchema.oauthRefreshToken.clientId,
        createdAt: authSchema.oauthRefreshToken.createdAt,
      })
      .from(authSchema.oauthRefreshToken)
      .where(eq(authSchema.oauthRefreshToken.token, hashStoredOAuthToken(body.refresh_token)))
      .limit(1);

    return row
      ? {
          grantType: 'refresh_token',
          userId: row.userId,
          clientId: row.clientId,
          createdAt: row.createdAt,
          refreshTokenId: row.id,
        }
      : null;
  }

  if (body.grant_type === 'authorization_code' && typeof body.code === 'string' && body.code.length > 0) {
    const [row] = await db
      .select({
        value: authSchema.verification.value,
        createdAt: authSchema.verification.createdAt,
      })
      .from(authSchema.verification)
      .where(eq(authSchema.verification.identifier, hashStoredOAuthToken(body.code)))
      .limit(1);

    if (!row?.value) {
      return null;
    }

    try {
      const parsed = JSON.parse(row.value) as {
        userId?: unknown;
        query?: { client_id?: unknown };
      };
      const clientId =
        typeof parsed.query?.client_id === 'string'
          ? parsed.query.client_id
          : typeof body.client_id === 'string'
            ? body.client_id
            : null;

      if (typeof parsed.userId === 'string' && clientId) {
        return {
          grantType: 'authorization_code',
          userId: parsed.userId,
          clientId,
          createdAt: row.createdAt,
        };
      }

      return null;
    } catch {
      return null;
    }
  }

  return null;
}

function decodeUnverifiedJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export const auth = betterAuth({
  secret: ENV.BETTER_AUTH_SECRET,
  baseURL: ENV.BETTER_AUTH_URL,
  disabledPaths: ['/token'],
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: authSchema,
  }),
  socialProviders: {
    google: {
      clientId: ENV.GOOGLE_CLIENT_ID,
      clientSecret: ENV.GOOGLE_CLIENT_SECRET,
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === '/oauth2/consent' && ctx.body?.accept === true) {
        const session = await getSessionFromCtx(ctx);

        if (session) {
          await assertMcpPlanEnabled(session.user.id, ctx.headers);
        }

        return;
      }

      if (ctx.path === '/oauth2/authorize') {
        const session = await getSessionFromCtx(ctx);

        if (!session) {
          return;
        }

        const plan = await getUserPlan(session.user.id, ctx.headers);

        if (getPlanLimits(plan).mcpEnabled) {
          return;
        }

        // Prevent downgraded accounts from reusing an existing consent row to
        // mint new codes silently; route them to /oauth/consent to see the Pro
        // upgrade prompt while keeping existing grants intact for resubscribing.
        const rawPrompt = ctx.query?.prompt ?? ctx.body?.prompt;

        if (hasPromptValue(rawPrompt, 'none')) {
          throw new APIError('FORBIDDEN', {
            error: 'access_denied',
            error_description: MCP_PRO_MESSAGE,
            message: MCP_PRO_MESSAGE,
          });
        }

        if (ctx.body && typeof ctx.body === 'object' && 'prompt' in ctx.body) {
          ctx.body.prompt = appendPromptValue(ctx.body.prompt, 'consent');
        } else if (ctx.query && typeof ctx.query === 'object') {
          ctx.query.prompt = appendPromptValue(ctx.query.prompt, 'consent');
        }

        return;
      }

      if (ctx.path === '/oauth2/token' && ctx.body && typeof ctx.body === 'object') {
        const grant = await resolveTokenGrant(ctx.body as Record<string, unknown>);

        if (grant) {
          const activeGrant = await getActiveConsentForClient(grant.userId, grant.clientId);
          // Better Auth stores authorization_code timestamps truncated to whole
          // seconds while refresh tokens preserve milliseconds.
          const issuedBeforeCurrentConsent = activeGrant
            ? grant.grantType === 'authorization_code'
              ? isJwtIssuedBeforeConsent(
                  grant.createdAt ? Math.floor(grant.createdAt.getTime() / 1000) : null,
                  activeGrant.createdAt,
                )
              : isCredentialIssuedBeforeConsent(grant.createdAt, activeGrant.createdAt)
            : false;

          if (!activeGrant || activeGrant.clientDisabled || issuedBeforeCurrentConsent) {
            if (grant.refreshTokenId) {
              await db
                .delete(authSchema.oauthRefreshToken)
                .where(eq(authSchema.oauthRefreshToken.id, grant.refreshTokenId));
            }

            throw new APIError('BAD_REQUEST', {
              error: 'invalid_grant',
              error_description: 'Client access has been revoked.',
            });
          }

          await assertMcpPlanEnabled(grant.userId, ctx.headers);
        }

        return;
      }

      if (ctx.path === '/oauth2/userinfo') {
        const authHeader = ctx.headers?.get('authorization') ?? '';
        const match = /^Bearer\s+(.+)$/i.exec(authHeader);
        const claims = match?.[1] ? decodeUnverifiedJwtPayload(match[1].trim()) : null;
        const userId = typeof claims?.sub === 'string' && claims.sub.length > 0 ? claims.sub : null;
        const clientId = typeof claims?.azp === 'string' && claims.azp.length > 0 ? claims.azp : null;

        if (userId && clientId) {
          const activeGrant = await getActiveConsentForClient(userId, clientId);
          const issuedBeforeCurrentConsent = activeGrant
            ? isJwtIssuedBeforeConsent(claims?.iat, activeGrant.createdAt)
            : false;

          if (!activeGrant || activeGrant.clientDisabled || issuedBeforeCurrentConsent) {
            throw new APIError('UNAUTHORIZED', {
              error: 'invalid_token',
              error_description: 'Client access has been revoked.',
            });
          }
        }
      }
    }),
  },
  plugins: [
    jwt({
      disableSettingJwtHeader: true,
      jwt: {
        issuer: authIssuer,
      },
    }),
    mcp({
      loginPage: '/login',
      consentPage: '/oauth/consent',
      resource: mcpResource,
      scopes: [...MCP_OAUTH_SCOPES],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: 'infer',
    }),
    cimd({
      fetchClientMetadataResource,
      metadataProfile: 'mcp-2026-07-28',
    }),
    tanstackStartCookies(), // make sure this is the last plugin in the array
  ],
});
