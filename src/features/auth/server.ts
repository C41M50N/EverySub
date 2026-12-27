import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp } from '@better-auth/mcp';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { tanstackStartCookies } from 'better-auth/tanstack-start';
import { ENV } from 'varlock/env';

import { getAuthIssuer, getMcpResourceUrl, MCP_OAUTH_SCOPES } from '@/features/mcp/config';
import { getPlanLimits, MCP_PRO_MESSAGE } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import * as authSchema from '@/lib/db/auth-schema';

const authIssuer = getAuthIssuer(ENV.BETTER_AUTH_URL);
const mcpResource = getMcpResourceUrl(ENV.BETTER_AUTH_URL);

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
      if (ctx.path !== '/oauth2/consent' || ctx.body?.accept !== true) {
        return;
      }

      const session = await getSessionFromCtx(ctx);

      if (!session) {
        return;
      }

      const plan = await getUserPlan(session.user.id, ctx.headers);

      if (!getPlanLimits(plan).mcpEnabled) {
        throw new APIError('FORBIDDEN', {
          error: 'access_denied',
          error_description: MCP_PRO_MESSAGE,
          message: MCP_PRO_MESSAGE,
        });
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
