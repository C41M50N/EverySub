import { createHash, createHmac, randomBytes } from 'node:crypto';

import { addDays } from 'date-fns';
import { and, eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';
import { describe, expect, it } from 'vitest';

import { disconnectMyMcpClient, getMyMcpSettings } from '@/features/mcp/connections';
import { handleAuthRouteRequest } from '@/features/mcp/discovery';
import { handleMcpHttpRequest } from '@/features/mcp/http';
import { extractSignedOAuthQuery } from '@/features/mcp/oauth-utils';
import { DEV_PLAN_COOKIE } from '@/features/plans/server';
import { generateId } from '@/lib/data-utils';
import { db } from '@/lib/db';
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  session as sessionTable,
} from '@/lib/db/auth-schema';
import { seedAccount } from '@/test/db';

const BASE_URL = ENV.BETTER_AUTH_URL;
const MCP_URL = `${new URL(BASE_URL).origin}/mcp`;
const REDIRECT_URI = 'http://127.0.0.1:43219/callback';

async function authorizeClientForUser(
  userId: string,
  options: {
    clientName?: string;
    scope?: string;
  } = {},
) {
  const sessionToken = randomBytes(32).toString('base64url');
  const now = new Date();
  await db.insert(sessionTable).values({
    id: generateId(),
    token: sessionToken,
    userId,
    expiresAt: addDays(now, 7),
    updatedAt: now,
  });
  const sig = createHmac('sha256', ENV.BETTER_AUTH_SECRET).update(sessionToken).digest('base64');
  const sessionCookie = `better-auth.session_token=${encodeURIComponent(`${sessionToken}.${sig}`)}`;

  const regRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: options.clientName ?? 'Claude Desktop',
        redirect_uris: [REDIRECT_URI],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    }),
  );
  const { client_id: clientId } = (await regRes.json()) as { client_id: string };

  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const authorizeParams = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope: options.scope ?? 'openid offline_access subscriptions:read subscriptions:write',
    resource: MCP_URL,
  });

  const cookieHeader = `${sessionCookie}; ${DEV_PLAN_COOKIE}=pro`;
  const authRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/authorize?${authorizeParams.toString()}`, {
      headers: { Cookie: cookieHeader },
    }),
  );
  const consentLocation = authRes.headers.get('location') ?? '';
  const signedQuery = extractSignedOAuthQuery(new URL(consentLocation, BASE_URL).search) ?? '';

  const consentRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        Origin: BASE_URL,
      },
      body: JSON.stringify({ accept: true, oauth_query: signedQuery }),
    }),
  );
  const consentBody = (await consentRes.json()) as { url: string };
  const code = new URL(consentBody.url).searchParams.get('code') ?? '';

  const tokenRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: verifier,
        resource: MCP_URL,
      }),
    }),
  );
  const tokenBody = (await tokenRes.json()) as { access_token: string; refresh_token: string };

  return {
    clientId,
    accessToken: tokenBody.access_token,
    refreshToken: tokenBody.refresh_token,
  };
}

function callMcpListTools(token: string) {
  return handleMcpHttpRequest(
    new Request(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    }),
  );
}

describe('MCP connected clients management', () => {
  it('lists only the user’s clients, isolates disconnects, and revokes both access and refresh tokens immediately', async () => {
    const userA = await seedAccount();
    const userB = await seedAccount();

    const grantA = await authorizeClientForUser(userA.userId, {
      clientName: 'Claude Desktop',
      scope: 'openid offline_access subscriptions:read subscriptions:write',
    });
    const grantB = await authorizeClientForUser(userB.userId, {
      clientName: 'Cursor',
      scope: 'openid offline_access subscriptions:read',
    });

    const settingsA = await getMyMcpSettings({ userId: userA.userId, plan: 'pro' });
    expect(settingsA.mcpEnabled).toBe(true);
    expect(settingsA.mcpUrl).toBe(MCP_URL);
    expect(settingsA.clients).toHaveLength(1);
    expect(settingsA.clients[0]).toMatchObject({
      clientId: grantA.clientId,
      name: 'Claude Desktop',
      redirectTarget: '127.0.0.1:43219',
      isLoopbackRedirect: true,
      isVerifiedClient: false,
      canRead: true,
      canWrite: true,
    });
    expect(settingsA.clients[0]?.connectedAt).toBeInstanceOf(Date);

    // Token works before disconnect.
    expect((await callMcpListTools(grantA.accessToken)).status).toBe(200);

    // User B cannot disconnect User A's client.
    const crossUserResult = await disconnectMyMcpClient({ userId: userB.userId, clientId: grantA.clientId });
    expect(crossUserResult.disconnected).toBe(false);
    expect((await callMcpListTools(grantA.accessToken)).status).toBe(200);

    // User A disconnects their own client.
    const disconnectResult = await disconnectMyMcpClient({ userId: userA.userId, clientId: grantA.clientId });
    expect(disconnectResult.disconnected).toBe(true);

    // Idempotent second call returns false.
    expect((await disconnectMyMcpClient({ userId: userA.userId, clientId: grantA.clientId })).disconnected).toBe(false);

    // Client disappears for User A while User B remains untouched.
    expect((await getMyMcpSettings({ userId: userA.userId, plan: 'pro' })).clients).toEqual([]);
    expect((await getMyMcpSettings({ userId: userB.userId, plan: 'pro' })).clients).toHaveLength(1);
    expect((await callMcpListTools(grantB.accessToken)).status).toBe(200);

    // Access token is immediately rejected by /mcp.
    expect((await callMcpListTools(grantA.accessToken)).status).toBe(401);

    // Refresh token is also deleted and rejected by /oauth2/token.
    const refreshRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: grantA.refreshToken,
          client_id: grantA.clientId,
          resource: MCP_URL,
        }),
      }),
    );
    expect(refreshRes.status).toBe(400);

    const [remainingRefresh, remainingAccess] = await Promise.all([
      db
        .select({ id: oauthRefreshToken.id })
        .from(oauthRefreshToken)
        .where(and(eq(oauthRefreshToken.userId, userA.userId), eq(oauthRefreshToken.clientId, grantA.clientId))),
      db
        .select({ id: oauthAccessToken.id })
        .from(oauthAccessToken)
        .where(and(eq(oauthAccessToken.userId, userA.userId), eq(oauthAccessToken.clientId, grantA.clientId))),
    ]);
    expect(remainingRefresh).toEqual([]);
    expect(remainingAccess).toEqual([]);
  });

  it('surfaces trust cues accurately, omits disabled clients, and lets downgraded Free accounts view and disconnect', async () => {
    const { userId } = await seedAccount();
    const now = new Date('2026-10-05T15:00:00.000Z');
    const older = new Date('2026-10-01T15:00:00.000Z');

    const spoofedClientId = `dcr-${generateId()}`;
    const cimdClientId = `https://claude.ai/oauth/client-${generateId()}.json`;
    const disabledClientId = `disabled-${generateId()}`;

    await db.insert(oauthClient).values([
      {
        id: generateId(),
        clientId: spoofedClientId,
        name: 'Claude',
        uri: 'https://claude.ai',
        redirectUris: ['http://127.0.0.1:43219/cb', 'https://attacker.example/cb'],
        disabled: false,
      },
      {
        id: generateId(),
        clientId: cimdClientId,
        clientDiscoveryId: generateId(),
        name: 'Claude Web',
        uri: 'https://claude.ai',
        redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
        disabled: false,
      },
      {
        id: generateId(),
        clientId: disabledClientId,
        name: 'Old Client',
        redirectUris: ['https://old.example/cb'],
        disabled: true,
      },
    ]);

    await db.insert(oauthConsent).values([
      {
        id: generateId(),
        userId,
        clientId: spoofedClientId,
        scopes: ['subscriptions:read'],
        createdAt: older,
        updatedAt: older,
      },
      {
        id: generateId(),
        userId,
        clientId: cimdClientId,
        scopes: ['subscriptions:read', 'subscriptions:write'],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: generateId(),
        userId,
        clientId: disabledClientId,
        scopes: ['subscriptions:read'],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const freeSettings = await getMyMcpSettings({ userId, plan: 'free' });
    expect(freeSettings.mcpEnabled).toBe(false);
    expect(freeSettings.clients.map((client) => client.clientId)).toEqual([cimdClientId, spoofedClientId]);

    expect(freeSettings.clients[0]).toMatchObject({
      clientId: cimdClientId,
      name: 'Claude Web',
      verifiedUri: 'https://claude.ai/',
      isVerifiedClient: true,
      isLoopbackRedirect: false,
      canRead: true,
      canWrite: true,
    });

    // Mixed loopback + external redirects must not receive a "Local client" badge,
    // and spoofed client_uri must be suppressed.
    expect(freeSettings.clients[1]).toMatchObject({
      clientId: spoofedClientId,
      name: 'Claude',
      verifiedUri: null,
      isVerifiedClient: false,
      isLoopbackRedirect: false,
      canRead: true,
      canWrite: false,
    });

    // Free users can still disconnect paused clients.
    expect((await disconnectMyMcpClient({ userId, clientId: spoofedClientId })).disconnected).toBe(true);
    expect((await getMyMcpSettings({ userId, plan: 'free' })).clients.map((client) => client.clientId)).toEqual([
      cimdClientId,
    ]);
  });
});
