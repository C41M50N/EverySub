import { describe, expect, it } from 'vitest';

import { describeOAuthScopes, getAuthIssuer, getMcpResourceUrl, parseScopeParam } from '@/features/mcp/config';
import {
  describeRedirectUri,
  extractSignedOAuthQuery,
  hasOAuthPromptParams,
  isPublicOAuthAuthPath,
  isWellKnownDiscoveryPath,
  resolveVerifiedClientUri,
  sanitizeExternalHttpUrl,
  shouldForceAccountPrompt,
} from '@/features/mcp/oauth-utils';

describe('MCP config URL helpers', () => {
  it('derives the root issuer and /mcp resource URL from BETTER_AUTH_URL', () => {
    expect(getAuthIssuer('https://everysub.app/api/auth')).toBe('https://everysub.app');
    expect(getMcpResourceUrl('https://everysub.app/api/auth/')).toBe('https://everysub.app/mcp');
    expect(getMcpResourceUrl('http://localhost:3000')).toBe('http://localhost:3000/mcp');
  });
});

describe('OAuth scope parsing and descriptions', () => {
  it('deduplicates scopes and orders subscription permissions ahead of refresh, identity, and unknown scopes', () => {
    const parsed = parseScopeParam(
      '  email openid custom:beta subscriptions:write subscriptions:read email offline_access  ',
    );
    expect(parsed).toEqual([
      'email',
      'openid',
      'custom:beta',
      'subscriptions:write',
      'subscriptions:read',
      'offline_access',
    ]);

    const described = describeOAuthScopes(parsed);
    expect(described.map((item) => item.key)).toEqual([
      'subscriptions:read',
      'subscriptions:write',
      'offline_access',
      'identity',
      'custom:beta',
    ]);
  });

  it('handles empty scope input', () => {
    expect(parseScopeParam(undefined)).toEqual([]);
    expect(parseScopeParam('   ')).toEqual([]);
    expect(describeOAuthScopes([])).toEqual([]);
  });
});

describe('OAuth signed query helpers', () => {
  it('strips unsigned parameters like error while keeping ba_param-covered parameters and sig', () => {
    const raw =
      '?client_id=abc&scope=subscriptions%3Aread&exp=9999999999&ba_param=client_id&ba_param=scope&ba_param=exp&ba_param=ba_param&sig=test-sig&error=access_denied';

    const extracted = extractSignedOAuthQuery(raw);
    expect(extracted).not.toBeNull();

    const params = new URLSearchParams(extracted!);
    expect(params.get('client_id')).toBe('abc');
    expect(params.get('scope')).toBe('subscriptions:read');
    expect(params.get('sig')).toBe('test-sig');
    expect(params.get('error')).toBeNull();
  });

  it('returns null when sig or client_id is missing', () => {
    expect(hasOAuthPromptParams('?client_id=abc&sig=test-sig')).toBe(true);
    expect(hasOAuthPromptParams('?client_id=abc')).toBe(false);
    expect(extractSignedOAuthQuery('?client_id=abc')).toBeNull();
    expect(extractSignedOAuthQuery('?sig=only-sig')).toBeNull();
    expect(extractSignedOAuthQuery('')).toBeNull();
  });

  it('detects when prompt=login, prompt=select_account, or max_age=0 requires re-authentication', () => {
    expect(shouldForceAccountPrompt(new URLSearchParams('prompt=login'))).toBe(true);
    expect(shouldForceAccountPrompt(new URLSearchParams('prompt=consent%20select_account'))).toBe(true);
    expect(shouldForceAccountPrompt(new URLSearchParams('max_age=0'))).toBe(true);
    expect(shouldForceAccountPrompt(new URLSearchParams('prompt=consent&max_age=300'))).toBe(false);
  });
});

describe('client URL and redirect URI formatting', () => {
  it('accepts only http and https external URLs', () => {
    expect(sanitizeExternalHttpUrl('https://claude.ai/settings')).toBe('https://claude.ai/settings');
    expect(sanitizeExternalHttpUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalHttpUrl('data:text/html,hi')).toBeNull();
    expect(sanitizeExternalHttpUrl('not a url')).toBeNull();
  });

  it('formats loopback, remote HTTPS, custom-scheme, and authority-free reverse-domain redirect URIs', () => {
    expect(describeRedirectUri('http://127.0.0.1:4321/callback')).toEqual({
      target: '127.0.0.1:4321',
      host: '127.0.0.1:4321',
      isLoopback: true,
    });
    expect(describeRedirectUri('http://localhost:6274/oauth/callback')).toEqual({
      target: 'localhost:6274',
      host: 'localhost:6274',
      isLoopback: true,
    });
    expect(describeRedirectUri('https://claude.ai/api/mcp/auth_callback')).toEqual({
      target: 'claude.ai',
      host: 'claude.ai',
      isLoopback: false,
    });
    expect(describeRedirectUri('cursor://anysphere.cursor-mcp/oauth/callback')).toEqual({
      target: 'cursor://anysphere.cursor-mcp',
      host: null,
      isLoopback: false,
    });
    expect(describeRedirectUri('com.example.app:/callback')).toEqual({
      target: 'com.example.app',
      host: null,
      isLoopback: false,
    });
  });

  it('rejects unverified client_uri values whose host differs from the redirect and CIMD hosts', () => {
    expect(
      resolveVerifiedClientUri({
        clientUri: 'https://claude.ai',
        redirectHost: 'evil.example',
        clientId: 'dcr-client-id',
        isCimdClient: false,
      }),
    ).toBeNull();

    expect(
      resolveVerifiedClientUri({
        clientUri: 'https://claude.ai/docs',
        redirectHost: 'claude.ai',
        clientId: 'dcr-client-id',
        isCimdClient: false,
      }),
    ).toBe('https://claude.ai/docs');

    expect(
      resolveVerifiedClientUri({
        clientUri: 'https://cursor.com',
        redirectHost: '127.0.0.1:4321',
        clientId: 'https://cursor.com/oauth/client.json',
        isCimdClient: true,
      }),
    ).toBe('https://cursor.com/');
  });
});

describe('discovery and CORS path allowlists', () => {
  it('allows only supported well-known OAuth discovery paths', () => {
    expect(isWellKnownDiscoveryPath('/.well-known/oauth-protected-resource')).toBe(true);
    expect(isWellKnownDiscoveryPath('/.well-known/oauth-protected-resource/mcp')).toBe(true);
    expect(isWellKnownDiscoveryPath('/.well-known/oauth-authorization-server')).toBe(true);
    expect(isWellKnownDiscoveryPath('/.well-known/openid-configuration')).toBe(true);
    expect(isWellKnownDiscoveryPath('/.well-known/security.txt')).toBe(false);
    expect(isWellKnownDiscoveryPath('/.well-known/oauth-protected-resource/other')).toBe(false);
  });

  it('restricts wildcard CORS on /api/auth to public OAuth protocol endpoints', () => {
    expect(isPublicOAuthAuthPath('/api/auth/jwks')).toBe(true);
    expect(isPublicOAuthAuthPath('/api/auth/oauth2/token')).toBe(true);
    expect(isPublicOAuthAuthPath('/api/auth/oauth2/register')).toBe(true);
    expect(isPublicOAuthAuthPath('/api/auth/oauth2/revoke')).toBe(true);
    expect(isPublicOAuthAuthPath('/api/auth/oauth2/consent')).toBe(false);
    expect(isPublicOAuthAuthPath('/api/auth/get-session')).toBe(false);
    expect(isPublicOAuthAuthPath('/api/auth/sign-in/social')).toBe(false);
    expect(isPublicOAuthAuthPath('/api/auth/.well-known/openid-configuration')).toBe(false);
  });
});
