import { createHash, createHmac, randomBytes } from 'node:crypto';

import { requireMcpAuth } from '@better-auth/mcp';
import { addDays } from 'date-fns';
import { eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';
import { describe, expect, it } from 'vitest';

import { auth } from '@/features/auth/server';
import { getMcpResourceUrl } from '@/features/mcp/config';
import { handleAuthRouteRequest, handleWellKnownRequest } from '@/features/mcp/discovery';
import { getOAuthConsentDetails, getOAuthLoginPromptDetails } from '@/features/mcp/oauth';
import { extractSignedOAuthQuery } from '@/features/mcp/oauth-utils';
import { DEV_PLAN_COOKIE } from '@/features/plans/server';
import { generateId } from '@/lib/data-utils';
import { db } from '@/lib/db';
import { oauthConsent, session as sessionTable } from '@/lib/db/auth-schema';
import { seedAccount } from '@/test/db';

const BASE_URL = ENV.BETTER_AUTH_URL;
const MCP_RESOURCE = getMcpResourceUrl(BASE_URL);
const REDIRECT_URI = 'http://127.0.0.1:43210/callback';

async function createSessionCookie(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();

  await db.insert(sessionTable).values({
    id: generateId(),
    token,
    userId,
    expiresAt: addDays(now, 7),
    updatedAt: now,
  });

  const signature = createHmac('sha256', ENV.BETTER_AUTH_SECRET).update(token).digest('base64');

  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

function createPkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  return { verifier, challenge };
}

async function registerPublicClient(overrides: { name?: string; redirectUri?: string; clientUri?: string } = {}) {
  const response = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: overrides.name ?? 'Test MCP Client',
        client_uri: overrides.clientUri,
        redirect_uris: [overrides.redirectUri ?? REDIRECT_URI],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    }),
  );

  expect(response.status).toBe(201);
  return (await response.json()) as { client_id: string };
}

function buildAuthorizeUrl(input: {
  clientId: string;
  codeChallenge: string;
  redirectUri?: string;
  scope?: string;
  state?: string;
  prompt?: string;
}) {
  const url = new URL(`${BASE_URL}/api/auth/oauth2/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri ?? REDIRECT_URI);
  url.searchParams.set('code_challenge', input.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('scope', input.scope ?? 'openid offline_access subscriptions:read subscriptions:write');
  url.searchParams.set('resource', MCP_RESOURCE);
  url.searchParams.set('state', input.state ?? 'test-state-123');
  if (input.prompt) {
    url.searchParams.set('prompt', input.prompt);
  }
  return url.toString();
}

describe('OAuth 2.1 and MCP discovery endpoints', () => {
  it('serves RFC 9728 protected resource metadata and RFC 8414 authorization server metadata with CORS', async () => {
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const response = await handleWellKnownRequest(new Request(`${BASE_URL}${path}`));
      expect(response.status).toBe(200);
      expect(response.headers.get('access-control-allow-origin')).toBe('*');

      const body = (await response.json()) as {
        resource: string;
        authorization_servers: string[];
        scopes_supported: string[];
        bearer_methods_supported: string[];
      };
      expect(body.resource).toBe(MCP_RESOURCE);
      expect(body.authorization_servers).toEqual([new URL(BASE_URL).origin]);
      expect(body.scopes_supported).toEqual(['subscriptions:read', 'subscriptions:write']);
      expect(body.bearer_methods_supported).toEqual(['header']);
    }

    const authServerRes = await handleWellKnownRequest(
      new Request(`${BASE_URL}/.well-known/oauth-authorization-server`),
    );
    expect(authServerRes.status).toBe(200);
    expect(authServerRes.headers.get('access-control-allow-origin')).toBe('*');

    const authServer = (await authServerRes.json()) as {
      issuer: string;
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint: string;
      jwks_uri: string;
      code_challenge_methods_supported: string[];
      client_id_metadata_document_supported: boolean;
    };
    expect(authServer.issuer).toBe(new URL(BASE_URL).origin);
    expect(authServer.authorization_endpoint).toBe(`${BASE_URL}/api/auth/oauth2/authorize`);
    expect(authServer.token_endpoint).toBe(`${BASE_URL}/api/auth/oauth2/token`);
    expect(authServer.registration_endpoint).toBe(`${BASE_URL}/api/auth/oauth2/register`);
    expect(authServer.jwks_uri).toBe(`${BASE_URL}/api/auth/jwks`);
    expect(authServer.code_challenge_methods_supported).toEqual(['S256']);
    expect(authServer.client_id_metadata_document_supported).toBe(true);

    const openIdRes = await handleWellKnownRequest(new Request(`${BASE_URL}/.well-known/openid-configuration`));
    expect(openIdRes.status).toBe(200);

    const unknownRes = await handleWellKnownRequest(new Request(`${BASE_URL}/.well-known/security.txt`));
    expect(unknownRes.status).toBe(404);
  });

  it('applies wildcard CORS only to public OAuth endpoints and disables /api/auth/token', async () => {
    const tokenPreflight = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, { method: 'OPTIONS' }),
    );
    expect(tokenPreflight.status).toBe(204);
    expect(tokenPreflight.headers.get('access-control-allow-origin')).toBe('*');

    const consentPreflight = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/consent`, { method: 'OPTIONS' }),
    );
    expect(consentPreflight.status).toBe(405);
    expect(consentPreflight.headers.get('access-control-allow-origin')).toBeNull();

    const disabledTokenRes = await handleAuthRouteRequest(new Request(`${BASE_URL}/api/auth/token`));
    expect(disabledTokenRes.status).toBe(404);
  });
});

describe('OAuth 2.1 authorization, consent, and token issuance', () => {
  it('walks through registration, login prompt validation, consent approval, token exchange, refresh, and JWT verification', async () => {
    const { userId } = await seedAccount();
    const sessionCookie = await createSessionCookie(userId);
    const { client_id: clientId } = await registerPublicClient({ name: 'Claude Desktop' });
    const pkce = createPkcePair();
    const authorizeUrl = buildAuthorizeUrl({ clientId, codeChallenge: pkce.challenge });

    // 1. Unauthenticated authorize redirects to /login with a valid signed prompt.
    const unauthRes = await handleAuthRouteRequest(new Request(authorizeUrl));
    expect(unauthRes.status).toBe(302);
    const loginLocation = unauthRes.headers.get('location');
    expect(loginLocation).toMatch(/^\/login\?/);

    const loginSearch = new URL(loginLocation!, BASE_URL).search;
    const validPrompt = await getOAuthLoginPromptDetails(loginSearch);
    expect(validPrompt.status).toBe('valid');
    if (validPrompt.status === 'valid') {
      expect(validPrompt.clientName).toBe('Claude Desktop');
      expect(validPrompt.forceAccountPrompt).toBe(false);
    }

    // Appended error param from a failed sign-in callback must not invalidate the prompt.
    expect((await getOAuthLoginPromptDetails(`${loginSearch}&error=callback_failed`)).status).toBe('valid');
    expect(await getOAuthLoginPromptDetails(`${loginSearch}&sig=tampered`)).toEqual({ status: 'expired' });
    expect(await getOAuthLoginPromptDetails('')).toEqual({ status: 'none' });

    // 2. Authenticated authorize redirects to /oauth/consent with a valid signed query.
    const authRes = await handleAuthRouteRequest(new Request(authorizeUrl, { headers: { Cookie: sessionCookie } }));
    expect(authRes.status).toBe(302);
    const consentLocation = authRes.headers.get('location');
    expect(consentLocation).toMatch(/^\/oauth\/consent\?/);

    const consentSearch = new URL(consentLocation!, BASE_URL).search;
    const consentDetails = await getOAuthConsentDetails({ userId, rawSearch: consentSearch, plan: 'pro' });
    expect(consentDetails.status).toBe('ready');
    if (consentDetails.status === 'ready') {
      expect(consentDetails.mcpEnabled).toBe(true);
      expect(consentDetails.client.name).toBe('Claude Desktop');
      expect(consentDetails.client.redirectTarget).toBe('127.0.0.1:43210');
      expect(consentDetails.client.isLoopbackRedirect).toBe(true);
      expect(consentDetails.client.isVerifiedClient).toBe(false);
      expect(consentDetails.scopes.map((s) => s.key)).toEqual([
        'subscriptions:read',
        'subscriptions:write',
        'offline_access',
        'identity',
      ]);
    }

    const tamperedConsent = await getOAuthConsentDetails({
      userId,
      rawSearch: consentSearch.replace(/sig=[^&]+/, 'sig=invalid'),
      plan: 'pro',
    });
    expect(tamperedConsent.status).toBe('invalid');

    // 3. Approving consent returns a redirect URI containing the authorization code and issuer.
    const signedOAuthQuery = extractSignedOAuthQuery(consentSearch);
    expect(signedOAuthQuery).not.toBeNull();

    const consentApproveRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionCookie,
        },
        body: JSON.stringify({ accept: true, oauth_query: signedOAuthQuery }),
      }),
    );
    expect(consentApproveRes.status).toBe(200);
    const consentResult = (await consentApproveRes.json()) as { redirect: boolean; url: string };
    expect(consentResult.redirect).toBe(true);

    const callbackUrl = new URL(consentResult.url);
    expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(REDIRECT_URI);
    expect(callbackUrl.searchParams.get('state')).toBe('test-state-123');
    expect(callbackUrl.searchParams.get('iss')).toBe(new URL(BASE_URL).origin);
    const code = callbackUrl.searchParams.get('code');
    expect(code).toBeTruthy();

    // 4. Exchange the authorization code + PKCE verifier for a resource-bound JWT access token.
    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: pkce.verifier,
      resource: MCP_RESOURCE,
    });
    const tokenRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
      }),
    );
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.headers.get('access-control-allow-origin')).toBe('*');

    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      token_type: string;
      scope: string;
    };
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.refresh_token).toBeTruthy();

    // 5. Verify the issued JWT through @better-auth/mcp's requireMcpAuth against the /mcp resource.
    const protectedHandler = requireMcpAuth(
      auth,
      (_req, claims) => Response.json({ sub: claims.sub, aud: claims.aud, iss: claims.iss, scope: claims.scope }),
      { issuer: new URL(BASE_URL).origin, resource: MCP_RESOURCE },
    );

    const unauthMcpRes = await protectedHandler(new Request(MCP_RESOURCE));
    expect(unauthMcpRes.status).toBe(401);
    expect(unauthMcpRes.headers.get('www-authenticate')).toContain('resource_metadata=');

    const verifiedRes = await protectedHandler(
      new Request(MCP_RESOURCE, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }),
    );
    expect(verifiedRes.status).toBe(200);
    const claims = (await verifiedRes.json()) as { sub: string; aud: string | string[]; iss: string; scope: string };
    expect(claims.sub).toBe(userId);
    expect(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).toContain(MCP_RESOURCE);
    expect(claims.iss).toBe(new URL(BASE_URL).origin);
    expect(claims.scope.split(' ')).toEqual(expect.arrayContaining(['subscriptions:read', 'subscriptions:write']));

    // 6. Refresh token grant yields a fresh resource-bound access token.
    const refreshBody = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token!,
      client_id: clientId,
      resource: MCP_RESOURCE,
    });
    const refreshRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: refreshBody.toString(),
      }),
    );
    expect(refreshRes.status).toBe(200);
    const refreshed = (await refreshRes.json()) as { access_token: string; refresh_token?: string };
    expect(refreshed.access_token).toBeTruthy();

    const refreshedVerifyRes = await protectedHandler(
      new Request(MCP_RESOURCE, {
        headers: { Authorization: `Bearer ${refreshed.access_token}` },
      }),
    );
    expect(refreshedVerifyRes.status).toBe(200);

    // 7. Subsequent authorize with already-granted consent skips /oauth/consent and issues a code directly.
    const repeatPkce = createPkcePair();
    const repeatAuthRes = await handleAuthRouteRequest(
      new Request(buildAuthorizeUrl({ clientId, codeChallenge: repeatPkce.challenge, state: 'repeat-state' }), {
        headers: { Cookie: sessionCookie },
      }),
    );
    expect(repeatAuthRes.status).toBe(302);
    const repeatCallback = new URL(repeatAuthRes.headers.get('location')!);
    expect(`${repeatCallback.origin}${repeatCallback.pathname}`).toBe(REDIRECT_URI);
    expect(repeatCallback.searchParams.get('code')).toBeTruthy();
    expect(repeatCallback.searchParams.get('state')).toBe('repeat-state');
  });

  it('rejects consent approval for Free users while allowing deny and stripping spoofed DCR client_uri', async () => {
    const { userId } = await seedAccount();
    const sessionCookie = await createSessionCookie(userId);
    const freeCookie = `${sessionCookie}; ${DEV_PLAN_COOKIE}=free`;
    const remoteRedirect = 'https://evil.example/callback';
    const { client_id: clientId } = await registerPublicClient({
      name: 'Claude',
      clientUri: 'https://claude.ai',
      redirectUri: remoteRedirect,
    });
    const pkce = createPkcePair();
    const authorizeUrl = buildAuthorizeUrl({
      clientId,
      codeChallenge: pkce.challenge,
      redirectUri: remoteRedirect,
    });

    const authRes = await handleAuthRouteRequest(new Request(authorizeUrl, { headers: { Cookie: freeCookie } }));
    expect(authRes.status).toBe(302);
    const consentSearch = new URL(authRes.headers.get('location')!, BASE_URL).search;

    const details = await getOAuthConsentDetails({ userId, rawSearch: consentSearch, plan: 'free' });
    expect(details.status).toBe('ready');
    if (details.status === 'ready') {
      expect(details.mcpEnabled).toBe(false);
      // Spoofed homepage URI does not match the redirect host and must be dropped.
      expect(details.client.verifiedUri).toBeNull();
      expect(details.client.redirectTarget).toBe('evil.example');
      expect(details.client.isVerifiedClient).toBe(false);
    }

    const signedOAuthQuery = extractSignedOAuthQuery(consentSearch);
    expect(signedOAuthQuery).not.toBeNull();

    // Direct POST with accept: true must be refused server-side for Free users.
    const approveRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: freeCookie,
        },
        body: JSON.stringify({ accept: true, oauth_query: signedOAuthQuery }),
      }),
    );
    expect(approveRes.status).toBe(403);

    const consentsAfterReject = await db.select().from(oauthConsent).where(eq(oauthConsent.userId, userId));
    expect(consentsAfterReject).toHaveLength(0);

    // Denying still succeeds and returns an access_denied redirect to the MCP client.
    const denyRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: freeCookie,
        },
        body: JSON.stringify({ accept: false, oauth_query: signedOAuthQuery }),
      }),
    );
    expect(denyRes.status).toBe(200);
    const denyResult = (await denyRes.json()) as { redirect: boolean; url: string };
    const denyUrl = new URL(denyResult.url);
    expect(denyUrl.searchParams.get('error')).toBe('access_denied');
  });

  it('pauses repeat authorize and token refresh after downgrading to Free, then restores access on Pro', async () => {
    const { userId } = await seedAccount();
    const sessionCookie = await createSessionCookie(userId);
    const freeCookie = `${sessionCookie}; ${DEV_PLAN_COOKIE}=free`;
    const { client_id: clientId } = await registerPublicClient({ name: 'Cursor' });

    // Grant consent and obtain tokens while on Pro.
    const pkce = createPkcePair();
    const authRes = await handleAuthRouteRequest(
      new Request(buildAuthorizeUrl({ clientId, codeChallenge: pkce.challenge }), {
        headers: { Cookie: sessionCookie },
      }),
    );
    const consentSearch = new URL(authRes.headers.get('location')!, BASE_URL).search;
    const consentApproveRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({ accept: true, oauth_query: extractSignedOAuthQuery(consentSearch) }),
      }),
    );
    const { url: callbackUrl } = (await consentApproveRes.json()) as { url: string };
    const code = new URL(callbackUrl).searchParams.get('code')!;

    // Even an in-flight authorization code cannot be exchanged after downgrading to Free.
    const downgradedCodeRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `${DEV_PLAN_COOKIE}=free` },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          client_id: clientId,
          code_verifier: pkce.verifier,
          resource: MCP_RESOURCE,
        }).toString(),
      }),
    );
    expect(downgradedCodeRes.status).toBe(403);

    // Exchange while Pro to get a refresh token.
    const proTokenRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          client_id: clientId,
          code_verifier: pkce.verifier,
          resource: MCP_RESOURCE,
        }).toString(),
      }),
    );
    expect(proTokenRes.status).toBe(200);
    const { refresh_token: refreshToken } = (await proTokenRes.json()) as { refresh_token: string };
    expect(refreshToken).toBeTruthy();

    // After downgrade: repeat authorize must NOT silently skip consent and mint a code.
    const repeatPkce = createPkcePair();
    const downgradedAuthRes = await handleAuthRouteRequest(
      new Request(buildAuthorizeUrl({ clientId, codeChallenge: repeatPkce.challenge }), {
        headers: { Cookie: freeCookie },
      }),
    );
    expect(downgradedAuthRes.status).toBe(302);
    expect(downgradedAuthRes.headers.get('location')).toMatch(/^\/oauth\/consent\?/);

    // Silent prompt=none authorize must fail with 403 while downgraded.
    const silentDowngradedRes = await handleAuthRouteRequest(
      new Request(buildAuthorizeUrl({ clientId, codeChallenge: repeatPkce.challenge, prompt: 'none' }), {
        headers: { Cookie: freeCookie },
      }),
    );
    expect(silentDowngradedRes.status).toBe(403);

    // Refresh token grant must be rejected while downgraded without consuming the refresh token.
    const downgradedRefreshRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `${DEV_PLAN_COOKIE}=free` },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: clientId,
          resource: MCP_RESOURCE,
        }).toString(),
      }),
    );
    expect(downgradedRefreshRes.status).toBe(403);

    // Existing consent stays intact and refreshing works immediately once back on Pro.
    const restoredRefreshRes = await handleAuthRouteRequest(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: clientId,
          resource: MCP_RESOURCE,
        }).toString(),
      }),
    );
    expect(restoredRefreshRes.status).toBe(200);
  });
});
