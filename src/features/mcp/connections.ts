import { and, eq, sql } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { describeOAuthScopes, getMcpResourceUrl, type ScopeDisplayItem } from '@/features/mcp/config';
import { ACTIVE_CONSENT_ORDER } from '@/features/mcp/grants';
import { describeRedirectUri, resolveVerifiedClientUri } from '@/features/mcp/oauth-utils';
import { getPlanLimits, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db } from '@/lib/db';
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, verification } from '@/lib/db/auth-schema';

export type ConnectedMcpClient = {
  clientId: string;
  name: string;
  verifiedUri: string | null;
  redirectTarget: string | null;
  isLoopbackRedirect: boolean;
  isVerifiedClient: boolean;
  disabled: boolean;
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
  const isLoopbackRedirect = described.length > 0 && described.every((item) => item.isLoopback);

  // Show external redirect hosts ahead of loopback URIs so mixed registrations
  // cannot hide an external destination behind localhost.
  const distinctTargets: string[] = [];
  const ordered = [...described.filter((item) => !item.isLoopback), ...described.filter((item) => item.isLoopback)];

  for (const item of ordered) {
    if (item.target && !distinctTargets.includes(item.target)) {
      distinctTargets.push(item.target);
    }
  }

  // Only surface a Website link when the client's identity is CIMD-backed so
  // unverified DCR registrations cannot imply affiliation via unused redirect URIs.
  const verifiedUri = input.isCimdClient
    ? resolveVerifiedClientUri({
        clientUri: input.clientUri,
        redirectHost: null,
        clientId: input.clientId,
        isCimdClient: true,
      })
    : null;

  return {
    redirectTarget: distinctTargets.length > 0 ? distinctTargets.join(', ') : null,
    isLoopbackRedirect,
    verifiedUri,
  };
}

export async function getMyMcpSettings(input: { userId: string; plan?: PlanTier }): Promise<McpSettingsData> {
  const [plan, rows] = await Promise.all([
    input.plan ?? getUserPlan(input.userId),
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
        clientDisabled: oauthClient.disabled,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthConsent.clientId, oauthClient.clientId))
      .where(eq(oauthConsent.userId, input.userId))
      .orderBy(...ACTIVE_CONSENT_ORDER),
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
      disabled: Boolean(row.clientDisabled),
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

    // Invalidate any unexchanged authorization codes issued before disconnect
    // so they cannot be redeemed even if the user immediately reconnects.
    await tx.delete(verification).where(
      sql`${verification.value} like '{%'
        and (${verification.value}::jsonb ->> 'type') = 'authorization_code'
        and (${verification.value}::jsonb ->> 'userId') = ${input.userId}
        and (${verification.value}::jsonb -> 'query' ->> 'client_id') = ${input.clientId}`,
    );

    return { disconnected: deletedConsents.length > 0 };
  });
}
