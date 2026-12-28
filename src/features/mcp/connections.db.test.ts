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

async function createSessionCookie(userId: string) {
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
  return `better-auth.session_token=${encodeURIComponent(`${sessionToken}.${sig}`)}; ${DEV_PLAN_COOKIE}=pro`;
}

async function registerDcrClient(clientName: string) {
  const regRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: clientName,
        redirect_uris: [REDIRECT_URI],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    }),
  );
  const { client_id: clientId } = (await regRes.json()) as { client_id: string };
  return clientId;
}

async function issueAuthorizationCode(input: { cookieHeader: string; clientId: string; scope: string }) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const authorizeParams = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope: input.scope,
    resource: MCP_URL,
  });

  const authRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/authorize?${authorizeParams.toString()}`, {
      headers: { Cookie: input.cookieHeader },
    }),
  );
  const location = authRes.headers.get('location') ?? '';
  const parsedLocation = new URL(location, BASE_URL);
  const directCode = parsedLocation.searchParams.get('code');

  if (directCode) {
    return { code: directCode, verifier };
  }

  const signedQuery = extractSignedOAuthQuery(parsedLocation.search) ?? '';
  const consentRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: input.cookieHeader,
        Origin: BASE_URL,
      },
      body: JSON.stringify({ accept: true, oauth_query: signedQuery }),
    }),
  );
  const consentBody = (await consentRes.json()) as { url: string };
  const code = new URL(consentBody.url).searchParams.get('code') ?? '';

  return { code, verifier };
}

function exchangeAuthorizationCode(input: { clientId: string; code: string; verifier: string }) {
  return handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: REDIRECT_URI,
        client_id: input.clientId,
        code_verifier: input.verifier,
        resource: MCP_URL,
      }),
    }),
  );
}

function exchangeRefreshToken(input: { clientId: string; refreshToken: string }) {
  return handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: input.refreshToken,
        client_id: input.clientId,
        resource: MCP_URL,
      }),
    }),
  );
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

function callUserInfo(token: string) {
  return handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/userinfo`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
}

describe('MCP connected clients management', () => {
  it('lists only the user’s clients, isolates disconnects, and revokes /mcp, /userinfo, refresh tokens, stored access tokens, and pending codes', async () => {
    const userA = await seedAccount();
    const userB = await seedAccount();
    const cookieA = await createSessionCookie(userA.userId);
    const cookieB = await createSessionCookie(userB.userId);

    const sharedClientId = await registerDcrClient('Claude Desktop');
    const scope = 'openid profile email offline_access subscriptions:read subscriptions:write';

    const codeA = await issueAuthorizationCode({ cookieHeader: cookieA, clientId: sharedClientId, scope });
    const tokenResA = await exchangeAuthorizationCode({ clientId: sharedClientId, ...codeA });
    const grantA = (await tokenResA.json()) as { access_token: string; refresh_token: string };

    // Also issue an authorization code that has not been exchanged yet.
    const pendingCodeA = await issueAuthorizationCode({ cookieHeader: cookieA, clientId: sharedClientId, scope });

    const codeB = await issueAuthorizationCode({
      cookieHeader: cookieB,
      clientId: sharedClientId,
      scope: 'openid offline_access subscriptions:read',
    });
    const tokenResB = await exchangeAuthorizationCode({ clientId: sharedClientId, ...codeB });
    const grantB = (await tokenResB.json()) as { access_token: string; refresh_token: string };

    // Seed stored opaque access tokens for both users on the same client so we
    // prove disconnect deletes User A's row without touching User B's row.
    const accessTokenRowA = generateId();
    const accessTokenRowB = generateId();
    await db.insert(oauthAccessToken).values([
      {
        id: accessTokenRowA,
        token: `opaque-a-${generateId()}`,
        clientId: sharedClientId,
        userId: userA.userId,
        scopes: ['subscriptions:read'],
      },
      {
        id: accessTokenRowB,
        token: `opaque-b-${generateId()}`,
        clientId: sharedClientId,
        userId: userB.userId,
        scopes: ['subscriptions:read'],
      },
    ]);

    const settingsA = await getMyMcpSettings({ userId: userA.userId, plan: 'pro' });
    expect(settingsA.mcpEnabled).toBe(true);
    expect(settingsA.mcpUrl).toBe(MCP_URL);
    expect(settingsA.clients).toHaveLength(1);
    expect(settingsA.clients[0]).toMatchObject({
      clientId: sharedClientId,
      name: 'Claude Desktop',
      redirectTarget: '127.0.0.1:43219',
      isLoopbackRedirect: true,
      isVerifiedClient: false,
      disabled: false,
      canRead: true,
      canWrite: true,
    });

    // Positive controls before disconnect: /mcp, /userinfo, and refresh all succeed.
    expect((await callMcpListTools(grantA.access_token)).status).toBe(200);
    expect((await callUserInfo(grantA.access_token)).status).toBe(200);
    const preDisconnectRefresh = await exchangeRefreshToken({
      clientId: sharedClientId,
      refreshToken: grantA.refresh_token,
    });
    expect(preDisconnectRefresh.status).toBe(200);
    const rotatedGrantA = (await preDisconnectRefresh.json()) as { access_token: string; refresh_token: string };

    // User B cannot disconnect User A's grant on the shared client.
    expect((await disconnectMyMcpClient({ userId: userB.userId, clientId: sharedClientId })).disconnected).toBe(true);
    expect((await callMcpListTools(rotatedGrantA.access_token)).status).toBe(200);

    // Re-authorize User B so we also verify User A disconnecting does not touch User B.
    const codeB2 = await issueAuthorizationCode({
      cookieHeader: cookieB,
      clientId: sharedClientId,
      scope: 'openid offline_access subscriptions:read',
    });
    const tokenResB2 = await exchangeAuthorizationCode({ clientId: sharedClientId, ...codeB2 });
    const grantB2 = (await tokenResB2.json()) as { access_token: string };
    await db.insert(oauthAccessToken).values({
      id: generateId(),
      token: `opaque-b2-${generateId()}`,
      clientId: sharedClientId,
      userId: userB.userId,
      scopes: ['subscriptions:read'],
    });

    // User A disconnects.
    expect((await disconnectMyMcpClient({ userId: userA.userId, clientId: sharedClientId })).disconnected).toBe(true);
    expect((await disconnectMyMcpClient({ userId: userA.userId, clientId: sharedClientId })).disconnected).toBe(false);

    // Client disappears for User A while User B's grant and stored access token remain intact.
    expect((await getMyMcpSettings({ userId: userA.userId, plan: 'pro' })).clients).toEqual([]);
    expect((await getMyMcpSettings({ userId: userB.userId, plan: 'pro' })).clients).toHaveLength(1);
    expect((await callMcpListTools(grantB2.access_token)).status).toBe(200);

    // User A's access token is immediately rejected by both /mcp and /oauth2/userinfo.
    expect((await callMcpListTools(rotatedGrantA.access_token)).status).toBe(401);
    expect((await callUserInfo(rotatedGrantA.access_token)).status).toBe(401);

    // User A's refresh token and pre-disconnect pending authorization code are rejected with invalid_grant.
    const refreshAfterRes = await exchangeRefreshToken({
      clientId: sharedClientId,
      refreshToken: rotatedGrantA.refresh_token,
    });
    expect(refreshAfterRes.status).toBe(400);
    expect(await refreshAfterRes.json()).toMatchObject({ error: 'invalid_grant' });

    const pendingCodeRes = await exchangeAuthorizationCode({ clientId: sharedClientId, ...pendingCodeA });
    expect(pendingCodeRes.status).toBe(400);
    expect(await pendingCodeRes.json()).toMatchObject({ error: 'invalid_grant' });

    const [remainingRefreshA, remainingAccessA, remainingAccessB] = await Promise.all([
      db
        .select({ id: oauthRefreshToken.id })
        .from(oauthRefreshToken)
        .where(and(eq(oauthRefreshToken.userId, userA.userId), eq(oauthRefreshToken.clientId, sharedClientId))),
      db
        .select({ id: oauthAccessToken.id })
        .from(oauthAccessToken)
        .where(and(eq(oauthAccessToken.userId, userA.userId), eq(oauthAccessToken.clientId, sharedClientId))),
      db
        .select({ id: oauthAccessToken.id })
        .from(oauthAccessToken)
        .where(and(eq(oauthAccessToken.userId, userB.userId), eq(oauthAccessToken.clientId, sharedClientId))),
    ]);
    expect(remainingRefreshA).toEqual([]);
    expect(remainingAccessA).toEqual([]);
    expect(remainingAccessB).toHaveLength(1);

    // Reconnecting the same client works with the fresh grant while old pre-disconnect credentials stay rejected.
    const reconnectCode = await issueAuthorizationCode({ cookieHeader: cookieA, clientId: sharedClientId, scope });
    const reconnectTokenRes = await exchangeAuthorizationCode({ clientId: sharedClientId, ...reconnectCode });
    expect(reconnectTokenRes.status).toBe(200);
    const reconnectedGrant = (await reconnectTokenRes.json()) as { access_token: string };
    expect((await callMcpListTools(reconnectedGrant.access_token)).status).toBe(200);

    // Pre-disconnect code cannot be exchanged even after reconnect (created before new consent).
    const staleCodeAfterReconnect = await exchangeAuthorizationCode({ clientId: sharedClientId, ...pendingCodeA });
    expect(staleCodeAfterReconnect.status).toBe(400);
    expect(await staleCodeAfterReconnect.json()).toMatchObject({ error: 'invalid_grant' });

    // Unused variable check guard for initial User B grant.
    expect(grantB.access_token).toBeTruthy();
  });

  it('suppresses spoofed DCR client_uri, lists disabled clients for revocation, deduplicates tied consents, and allows Free-plan disconnects', async () => {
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
        // Any-match DCR spoof: one redirect matches client_uri while another redirects externally.
        uri: 'https://claude.ai',
        redirectUris: ['http://127.0.0.1:43219/cb', 'https://claude.ai/x', 'https://attacker.example/cb'],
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
      // Two tied-timestamp rows for the same client (id "z-winner" > "a-older") plus a null-timestamp row.
      {
        id: 'a-older',
        userId,
        clientId: spoofedClientId,
        scopes: ['subscriptions:read', 'subscriptions:write'],
        createdAt: older,
        updatedAt: older,
      },
      {
        id: 'z-winner',
        userId,
        clientId: spoofedClientId,
        scopes: ['subscriptions:read'],
        createdAt: older,
        updatedAt: older,
      },
      {
        id: 'null-ts',
        userId,
        clientId: spoofedClientId,
        scopes: ['subscriptions:read', 'subscriptions:write'],
        createdAt: null,
        updatedAt: null,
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
    expect(freeSettings.clients).toHaveLength(3);

    const cimdRow = freeSettings.clients.find((client) => client.clientId === cimdClientId);
    expect(cimdRow).toMatchObject({
      clientId: cimdClientId,
      name: 'Claude Web',
      verifiedUri: 'https://claude.ai/',
      isVerifiedClient: true,
      isLoopbackRedirect: false,
      disabled: false,
      canRead: true,
      canWrite: true,
    });

    // DCR client never receives a Website link, lists external redirect hosts
    // ahead of loopback, and resolves the tied consent deterministically (z-winner).
    const spoofedRow = freeSettings.clients.find((client) => client.clientId === spoofedClientId);
    expect(spoofedRow).toMatchObject({
      clientId: spoofedClientId,
      name: 'Claude',
      verifiedUri: null,
      redirectTarget: 'claude.ai, attacker.example, 127.0.0.1:43219',
      isVerifiedClient: false,
      isLoopbackRedirect: false,
      disabled: false,
      canRead: true,
      canWrite: false,
    });

    // Disabled client stays visible with `disabled: true` so the user can revoke it.
    const disabledRow = freeSettings.clients.find((client) => client.clientId === disabledClientId);
    expect(disabledRow).toMatchObject({
      clientId: disabledClientId,
      name: 'Old Client',
      disabled: true,
    });

    // Disconnecting removes ALL duplicate consent rows for that client, even on Free.
    expect((await disconnectMyMcpClient({ userId, clientId: spoofedClientId })).disconnected).toBe(true);
    expect((await disconnectMyMcpClient({ userId, clientId: disabledClientId })).disconnected).toBe(true);

    const remainingSpoofedConsents = await db
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, spoofedClientId)));
    expect(remainingSpoofedConsents).toEqual([]);
    expect((await getMyMcpSettings({ userId, plan: 'free' })).clients.map((client) => client.clientId)).toEqual([
      cimdClientId,
    ]);
  });
});
