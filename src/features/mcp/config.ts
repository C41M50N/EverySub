export const MCP_PATH = '/mcp';

export const MCP_SCOPES = ['subscriptions:read', 'subscriptions:write'] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export const MCP_OAUTH_SCOPES = ['openid', 'profile', 'email', 'offline_access', ...MCP_SCOPES] as const;

export type McpOAuthScope = (typeof MCP_OAUTH_SCOPES)[number];

export type ScopeDisplayItem = {
  key: string;
  label: string;
  description: string;
};

const OIDC_IDENTITY_SCOPES = new Set(['openid', 'profile', 'email']);
const KNOWN_SCOPES = new Set<string>(MCP_OAUTH_SCOPES);

export function getAuthIssuer(baseUrl: string): string {
  return new URL(baseUrl).origin;
}

export function getMcpResourceUrl(baseUrl: string): string {
  return `${getAuthIssuer(baseUrl)}${MCP_PATH}`;
}

export function parseScopeParam(rawScope: string | null | undefined): string[] {
  if (!rawScope) {
    return [];
  }

  const seen = new Set<string>();
  const scopes: string[] = [];

  for (const token of rawScope.trim().split(/\s+/)) {
    if (token.length === 0 || seen.has(token)) {
      continue;
    }

    seen.add(token);
    scopes.push(token);
  }

  return scopes;
}

/**
 * Turns raw OAuth scope strings into deduplicated, user-facing permission items
 * for the consent screen, ordering subscription access ahead of background
 * refresh, account identity, and any unrecognized scope tokens.
 */
export function describeOAuthScopes(scopes: readonly string[]): ScopeDisplayItem[] {
  const scopeSet = new Set(scopes);
  const items: ScopeDisplayItem[] = [];

  if (scopeSet.has('subscriptions:read')) {
    items.push({
      key: 'subscriptions:read',
      label: 'Read your subscriptions and spending',
      description:
        'View your collections, subscriptions, categories, cost totals, upcoming charges, and recorded invoices.',
    });
  }

  if (scopeSet.has('subscriptions:write')) {
    items.push({
      key: 'subscriptions:write',
      label: 'Manage your subscriptions and collections',
      description:
        'Add, edit, deactivate, reactivate, move, or delete subscriptions, and create or rename collections.',
    });
  }

  if (scopeSet.has('offline_access')) {
    items.push({
      key: 'offline_access',
      label: 'Stay connected',
      description: 'Refresh access automatically so you do not need to sign in every hour.',
    });
  }

  if ([...OIDC_IDENTITY_SCOPES].some((scope) => scopeSet.has(scope))) {
    items.push({
      key: 'identity',
      label: 'Verify your EverySub account',
      description: 'Confirm your account identity, name, and email address.',
    });
  }

  for (const scope of scopeSet) {
    if (KNOWN_SCOPES.has(scope)) {
      continue;
    }

    items.push({
      key: scope,
      label: scope,
      description: 'Additional permission requested by this client.',
    });
  }

  return items;
}
