import { MCP_PATH } from '@/features/mcp/config';

const WELL_KNOWN_DISCOVERY_PATHS = new Set([
  '/.well-known/oauth-protected-resource',
  `/.well-known/oauth-protected-resource${MCP_PATH}`,
  '/.well-known/oauth-authorization-server',
  '/.well-known/openid-configuration',
]);

// Only public OAuth protocol endpoints receive wildcard CORS; cookie-backed
// session and consent routes must stay same-origin.
const PUBLIC_OAUTH_AUTH_PATHS = new Set([
  '/api/auth/jwks',
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/register',
  '/api/auth/oauth2/revoke',
  '/api/auth/oauth2/introspect',
  '/api/auth/oauth2/userinfo',
]);

function normalizePathname(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function isWellKnownDiscoveryPath(pathname: string): boolean {
  return WELL_KNOWN_DISCOVERY_PATHS.has(normalizePathname(pathname));
}

export function isPublicOAuthAuthPath(pathname: string): boolean {
  return PUBLIC_OAUTH_AUTH_PATHS.has(normalizePathname(pathname));
}

export function stripLeadingQuestionMark(rawSearch: string): string {
  return rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
}

export function hasOAuthPromptParams(rawSearch: string): boolean {
  const query = stripLeadingQuestionMark(rawSearch);

  if (!query) {
    return false;
  }

  const params = new URLSearchParams(query);

  return params.has('sig') && params.has('client_id');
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
  host: string | null;
  isLoopback: boolean;
} {
  if (!rawRedirectUri) {
    return { target: null, host: null, isLoopback: false };
  }

  try {
    const parsed = new URL(rawRedirectUri);
    const isLoopback =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';

    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { target: parsed.host, host: parsed.host.toLowerCase(), isLoopback };
    }

    // Native clients use either custom-scheme authority URIs (`cursor://host/path`)
    // or authority-free reverse-domain schemes (`com.example.app:/callback`).
    const scheme = parsed.protocol.slice(0, -1);
    const target = parsed.host ? `${parsed.protocol}//${parsed.host}` : scheme;

    return { target, host: null, isLoopback: false };
  } catch {
    return { target: null, host: null, isLoopback: false };
  }
}

/**
 * Only show a client-supplied homepage URI when its host matches a verified
 * identity (the validated redirect host, or the HTTPS host of a CIMD client_id).
 * Prevents dynamically registered clients from displaying a spoofed domain.
 */
export function resolveVerifiedClientUri(input: {
  clientUri: string | null | undefined;
  redirectHost: string | null;
  clientId: string;
  isCimdClient: boolean;
}): string | null {
  const sanitized = sanitizeExternalHttpUrl(input.clientUri);

  if (!sanitized) {
    return null;
  }

  const uriHost = new URL(sanitized).host.toLowerCase();

  if (input.redirectHost && uriHost === input.redirectHost) {
    return sanitized;
  }

  if (input.isCimdClient) {
    try {
      const clientIdUrl = new URL(input.clientId);

      if (clientIdUrl.protocol === 'https:' && clientIdUrl.host.toLowerCase() === uriHost) {
        return sanitized;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function shouldForceAccountPrompt(params: URLSearchParams): boolean {
  const prompts = (params.get('prompt') ?? '').split(/\s+/).filter(Boolean);

  if (prompts.includes('login') || prompts.includes('select_account')) {
    return true;
  }

  const maxAge = params.get('max_age');

  return maxAge !== null && Number(maxAge) === 0;
}
