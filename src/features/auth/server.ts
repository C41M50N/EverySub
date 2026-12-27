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

async function resolveTokenGrantUserId(body: Record<string, unknown>): Promise<string | null> {
  if (body.grant_type === 'refresh_token' && typeof body.refresh_token === 'string' && body.refresh_token.length > 0) {
    const [row] = await db
      .select({ userId: authSchema.oauthRefreshToken.userId })
      .from(authSchema.oauthRefreshToken)
      .where(eq(authSchema.oauthRefreshToken.token, hashStoredOAuthToken(body.refresh_token)))
      .limit(1);

    return row?.userId ?? null;
  }

  if (body.grant_type === 'authorization_code' && typeof body.code === 'string' && body.code.length > 0) {
    const [row] = await db
      .select({ value: authSchema.verification.value })
      .from(authSchema.verification)
      .where(eq(authSchema.verification.identifier, hashStoredOAuthToken(body.code)))
      .limit(1);

    if (!row?.value) {
      return null;
    }

    try {
      const parsed = JSON.parse(row.value) as { userId?: unknown };

      return typeof parsed.userId === 'string' ? parsed.userId : null;
    } catch {
      return null;
    }
  }

  return null;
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
        const userId = await resolveTokenGrantUserId(ctx.body as Record<string, unknown>);

        if (userId) {
          await assertMcpPlanEnabled(userId, ctx.headers);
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
