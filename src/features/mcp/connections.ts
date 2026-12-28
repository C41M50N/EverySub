import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { describeOAuthScopes, getMcpResourceUrl, type ScopeDisplayItem } from '@/features/mcp/config';
import { describeRedirectUri, resolveVerifiedClientUri } from '@/features/mcp/oauth-utils';
import { getPlanLimits, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from '@/lib/db/auth-schema';

export type ConnectedMcpClient = {
  clientId: string;
  name: string;
  verifiedUri: string | null;
  redirectTarget: string | null;
  isLoopbackRedirect: boolean;
  isVerifiedClient: boolean;
  canRead: boolean;
  canWrite: boolean;
  scopes: ScopeDisplayItem[];
  connectedAt: Date | null;
  updatedAt: Date | null;
};

export type McpSettingsData = {
  mcpEnabled: boolean;
  mcpUrl: string;
  clients: ConnectedMcpClient[];
};

function formatFallbackClientName(clientId: string, redirectTarget: string | null): string {
  if (redirectTarget) {
    return redirectTarget;
  }

  try {
    return new URL(clientId).hostname;
  } catch {
    return 'MCP client';
  }
}

function summarizeClientRedirects(input: {
  clientId: string;
  clientUri: string | null;
  redirectUris: string[];
  isCimdClient: boolean;
}): {
  redirectTarget: string | null;
  isLoopbackRedirect: boolean;
  verifiedUri: string | null;
} {
  const described = input.redirectUris.map((uri) => describeRedirectUri(uri));
  const primary = described[0] ?? { target: null, host: null, isLoopback: false };
  const isLoopbackRedirect = described.length > 0 && described.every((item) => item.isLoopback);

  let verifiedUri: string | null = null;
  for (const item of described) {
    verifiedUri = resolveVerifiedClientUri({
      clientUri: input.clientUri,
      redirectHost: item.host,
      clientId: input.clientId,
      isCimdClient: input.isCimdClient,
    });
    if (verifiedUri) {
      break;
    }
  }

  if (!verifiedUri && input.isCimdClient) {
    verifiedUri = resolveVerifiedClientUri({
      clientUri: input.clientUri,
      redirectHost: null,
      clientId: input.clientId,
      isCimdClient: true,
    });
  }

  return {
    redirectTarget: primary.target,
    isLoopbackRedirect,
    verifiedUri,
  };
}

export async function getMyMcpSettings(input: {
  userId: string;
  plan?: PlanTier;
  headers?: Headers;
}): Promise<McpSettingsData> {
  const [plan, rows] = await Promise.all([
    input.plan ?? getUserPlan(input.userId, input.headers),
    db
      .select({
        clientId: oauthConsent.clientId,
        scopes: oauthConsent.scopes,
        createdAt: oauthConsent.createdAt,
        updatedAt: oauthConsent.updatedAt,
        clientName: oauthClient.name,
        clientUri: oauthClient.uri,
        redirectUris: oauthClient.redirectUris,
        clientDiscoveryId: oauthClient.clientDiscoveryId,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthConsent.clientId, oauthClient.clientId))
      .where(
        and(eq(oauthConsent.userId, input.userId), or(isNull(oauthClient.disabled), eq(oauthClient.disabled, false))),
      )
      .orderBy(desc(oauthConsent.updatedAt), desc(oauthConsent.createdAt), desc(oauthConsent.id)),
  ]);

  const seenClientIds = new Set<string>();
  const clients: ConnectedMcpClient[] = [];

  for (const row of rows) {
    if (seenClientIds.has(row.clientId)) {
      continue;
    }
    seenClientIds.add(row.clientId);

    const isCimdClient = Boolean(row.clientDiscoveryId);
    const redirectSummary = summarizeClientRedirects({
      clientId: row.clientId,
      clientUri: row.clientUri,
      redirectUris: row.redirectUris,
      isCimdClient,
    });
    const scopeSet = new Set(row.scopes);

    clients.push({
      clientId: row.clientId,
      name: row.clientName?.trim() || formatFallbackClientName(row.clientId, redirectSummary.redirectTarget),
      verifiedUri: redirectSummary.verifiedUri,
      redirectTarget: redirectSummary.redirectTarget,
      isLoopbackRedirect: redirectSummary.isLoopbackRedirect,
      isVerifiedClient: isCimdClient,
      canRead: scopeSet.has('subscriptions:read'),
      canWrite: scopeSet.has('subscriptions:write'),
      scopes: describeOAuthScopes(row.scopes),
      connectedAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  return {
    mcpEnabled: getPlanLimits(plan).mcpEnabled,
    mcpUrl: getMcpResourceUrl(ENV.BETTER_AUTH_URL),
    clients,
  };
}

export async function disconnectMyMcpClient(input: {
  userId: string;
  clientId: string;
}): Promise<{ disconnected: boolean }> {
  return db.transaction(async (tx) => {
    const deletedConsents = await tx
      .delete(oauthConsent)
      .where(and(eq(oauthConsent.userId, input.userId), eq(oauthConsent.clientId, input.clientId)))
      .returning({ id: oauthConsent.id });

    await tx
      .delete(oauthAccessToken)
      .where(and(eq(oauthAccessToken.userId, input.userId), eq(oauthAccessToken.clientId, input.clientId)));

    await tx
      .delete(oauthRefreshToken)
      .where(and(eq(oauthRefreshToken.userId, input.userId), eq(oauthRefreshToken.clientId, input.clientId)));

    return { disconnected: deletedConsents.length > 0 };
  });
}
