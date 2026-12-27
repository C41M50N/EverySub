import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { describeOAuthScopes, parseScopeParam, type ScopeDisplayItem } from '@/features/mcp/config';
import { getPlanLimits, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import { oauthClient } from '@/lib/db/auth-schema';

export type OAuthClientDisplay = {
  clientId: string;
  name: string;
  uri: string | null;
  redirectTarget: string | null;
  isLoopbackRedirect: boolean;
};

export type OAuthConsentDetails =
  | {
      status: 'invalid';
      reason: string;
    }
  | {
      status: 'ready';
      mcpEnabled: boolean;
      client: OAuthClientDisplay;
      scopes: ScopeDisplayItem[];
      rawScopes: string[];
      resource: string | null;
    };

export type OAuthLoginPromptDetails = {
  isOAuthPrompt: boolean;
  clientName: string | null;
};

export function stripLeadingQuestionMark(rawSearch: string): string {
  return rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
}

/**
 * Extracts only the parameters covered by Better Auth's signed OAuth query
 * (`ba_param` allowlist), so unrelated query parameters such as `?error=...`
 * appended on an OAuth callback failure don't break signature verification.
 */
export function extractSignedOAuthQuery(rawSearch: string): string | null {
  const query = stripLeadingQuestionMark(rawSearch);

  if (!query) {
    return null;
  }

  const params = new URLSearchParams(query);

  if (!params.get('sig') || !params.get('client_id')) {
    return null;
  }

  const signedParamNames = params.getAll('ba_param');

  if (signedParamNames.length === 0) {
    return query;
  }

  const allowed = new Set(signedParamNames);
  const signedParams = new URLSearchParams();

  for (const [key, value] of params.entries()) {
    if (key === 'sig' || key === 'ba_param' || allowed.has(key)) {
      signedParams.append(key, value);
    }
  }

  return signedParams.toString();
}

export function sanitizeExternalHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function describeRedirectUri(rawRedirectUri: string | null | undefined): {
  target: string | null;
  isLoopback: boolean;
} {
  if (!rawRedirectUri) {
    return { target: null, isLoopback: false };
  }

  try {
    const parsed = new URL(rawRedirectUri);
    const isLoopback =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';

    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { target: parsed.host, isLoopback };
    }

    // Native/IDE clients often use custom URL schemes such as cursor:// or vscode://.
    return { target: `${parsed.protocol}//${parsed.host}`, isLoopback: false };
  } catch {
    return { target: null, isLoopback: false };
  }
}

function formatFallbackClientName(clientId: string, redirectTarget: string | null): string {
  if (redirectTarget) {
    return redirectTarget;
  }

  try {
    const parsed = new URL(clientId);
    return parsed.hostname;
  } catch {
    return 'MCP client';
  }
}

async function verifySignedQuery(rawSearch: string): Promise<URLSearchParams | null> {
  const signedQuery = extractSignedOAuthQuery(rawSearch);

  if (!signedQuery) {
    return null;
  }

  const isValid = await verifyOAuthQueryParams(signedQuery, ENV.BETTER_AUTH_SECRET);

  return isValid ? new URLSearchParams(signedQuery) : null;
}

export async function getOAuthLoginPromptDetails(rawSearch: string): Promise<OAuthLoginPromptDetails> {
  const params = await verifySignedQuery(rawSearch);

  if (!params) {
    return { isOAuthPrompt: false, clientName: null };
  }

  const clientId = params.get('client_id');

  if (!clientId) {
    return { isOAuthPrompt: false, clientName: null };
  }

  const [client] = await db
    .select({ name: oauthClient.name, disabled: oauthClient.disabled })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);

  if (!client || client.disabled) {
    return { isOAuthPrompt: false, clientName: null };
  }

  return {
    isOAuthPrompt: true,
    clientName: client.name?.trim() || null,
  };
}

export async function getOAuthConsentDetails(input: {
  userId: string;
  rawSearch: string;
  plan?: PlanTier;
}): Promise<OAuthConsentDetails> {
  const params = await verifySignedQuery(input.rawSearch);

  if (!params) {
    return {
      status: 'invalid',
      reason: 'This authorization link is invalid or has expired. Start the connection again from your MCP client.',
    };
  }

  const clientId = params.get('client_id');

  if (!clientId) {
    return {
      status: 'invalid',
      reason: 'This authorization link is missing an application identifier.',
    };
  }

  const [client] = await db
    .select({
      clientId: oauthClient.clientId,
      name: oauthClient.name,
      uri: oauthClient.uri,
      disabled: oauthClient.disabled,
    })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);

  if (!client || client.disabled) {
    return {
      status: 'invalid',
      reason: 'This application could not be found or is no longer available.',
    };
  }

  const plan = input.plan ?? (await getUserPlan(input.userId));
  const { mcpEnabled } = getPlanLimits(plan);
  const rawScopes = parseScopeParam(params.get('scope'));
  const redirect = describeRedirectUri(params.get('redirect_uri'));

  return {
    status: 'ready',
    mcpEnabled,
    client: {
      clientId: client.clientId,
      name: client.name?.trim() || formatFallbackClientName(client.clientId, redirect.target),
      uri: sanitizeExternalHttpUrl(client.uri),
      redirectTarget: redirect.target,
      isLoopbackRedirect: redirect.isLoopback,
    },
    scopes: describeOAuthScopes(rawScopes),
    rawScopes,
    resource: params.get('resource'),
  };
}
