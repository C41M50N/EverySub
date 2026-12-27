import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { describeOAuthScopes, parseScopeParam, type ScopeDisplayItem } from '@/features/mcp/config';
import {
  describeRedirectUri,
  extractSignedOAuthQuery,
  hasOAuthPromptParams,
  resolveVerifiedClientUri,
  shouldForceAccountPrompt,
} from '@/features/mcp/oauth-utils';
import { getPlanLimits, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import { oauthClient } from '@/lib/db/auth-schema';

export type OAuthClientDisplay = {
  clientId: string;
  name: string;
  verifiedUri: string | null;
  redirectTarget: string | null;
  isLoopbackRedirect: boolean;
  isVerifiedClient: boolean;
};

export type OAuthConsentDetails =
  | {
      status: 'invalid';
      title: string;
      reason: string;
    }
  | {
      status: 'ready';
      mcpEnabled: boolean;
      signedOAuthQuery: string;
      client: OAuthClientDisplay;
      scopes: ScopeDisplayItem[];
      rawScopes: string[];
      resource: string | null;
    };

export type OAuthLoginPromptDetails =
  | {
      status: 'none';
    }
  | {
      status: 'expired';
    }
  | {
      status: 'valid';
      clientName: string | null;
      signedOAuthQuery: string;
      forceAccountPrompt: boolean;
    };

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

async function verifySignedQuery(rawSearch: string): Promise<{ signedQuery: string; params: URLSearchParams } | null> {
  const signedQuery = extractSignedOAuthQuery(rawSearch);

  if (!signedQuery) {
    return null;
  }

  const isValid = await verifyOAuthQueryParams(signedQuery, ENV.BETTER_AUTH_SECRET);

  if (!isValid) {
    return null;
  }

  return { signedQuery, params: new URLSearchParams(signedQuery) };
}

export async function getOAuthLoginPromptDetails(rawSearch: string): Promise<OAuthLoginPromptDetails> {
  if (!hasOAuthPromptParams(rawSearch)) {
    return { status: 'none' };
  }

  const verified = await verifySignedQuery(rawSearch);

  if (!verified) {
    return { status: 'expired' };
  }

  const clientId = verified.params.get('client_id');

  if (!clientId) {
    return { status: 'expired' };
  }

  const [client] = await db
    .select({ name: oauthClient.name, disabled: oauthClient.disabled })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);

  if (!client || client.disabled) {
    return { status: 'expired' };
  }

  return {
    status: 'valid',
    clientName: client.name?.trim() || null,
    signedOAuthQuery: verified.signedQuery,
    forceAccountPrompt: shouldForceAccountPrompt(verified.params),
  };
}

export async function getOAuthConsentDetails(input: {
  userId: string;
  rawSearch: string;
  plan?: PlanTier;
}): Promise<OAuthConsentDetails> {
  const verified = await verifySignedQuery(input.rawSearch);

  if (!verified) {
    return {
      status: 'invalid',
      title: 'Authorization link expired',
      reason: 'This authorization link is invalid or has expired. Start the connection again from your MCP client.',
    };
  }

  const clientId = verified.params.get('client_id');

  if (!clientId) {
    return {
      status: 'invalid',
      title: 'Authorization request incomplete',
      reason: 'This authorization link is missing an application identifier.',
    };
  }

  const [client] = await db
    .select({
      clientId: oauthClient.clientId,
      name: oauthClient.name,
      uri: oauthClient.uri,
      clientDiscoveryId: oauthClient.clientDiscoveryId,
      disabled: oauthClient.disabled,
    })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);

  if (!client || client.disabled) {
    return {
      status: 'invalid',
      title: 'Application unavailable',
      reason: 'This application could not be found or is no longer available.',
    };
  }

  const plan = input.plan ?? (await getUserPlan(input.userId));
  const { mcpEnabled } = getPlanLimits(plan);
  const rawScopes = parseScopeParam(verified.params.get('scope'));
  const redirect = describeRedirectUri(verified.params.get('redirect_uri'));
  const isCimdClient = Boolean(client.clientDiscoveryId);
  const verifiedUri = resolveVerifiedClientUri({
    clientUri: client.uri,
    redirectHost: redirect.host,
    clientId: client.clientId,
    isCimdClient,
  });

  return {
    status: 'ready',
    mcpEnabled,
    signedOAuthQuery: verified.signedQuery,
    client: {
      clientId: client.clientId,
      name: client.name?.trim() || formatFallbackClientName(client.clientId, redirect.target),
      verifiedUri,
      redirectTarget: redirect.target,
      isLoopbackRedirect: redirect.isLoopback,
      isVerifiedClient: isCimdClient,
    },
    scopes: describeOAuthScopes(rawScopes),
    rawScopes,
    resource: verified.params.get('resource'),
  };
}
