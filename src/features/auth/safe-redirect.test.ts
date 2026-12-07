import { describe, expect, it } from 'vitest';

import { FALLBACK_REDIRECT, getSafeRedirect } from '@/features/auth/safe-redirect';

describe('getSafeRedirect', () => {
  it('keeps same-origin rooted paths with query strings and hashes', () => {
    expect(getSafeRedirect('/settings/notifications?remindersFor=col-1#email')).toBe(
      '/settings/notifications?remindersFor=col-1#email',
    );
  });

  it.each([
    undefined,
    '',
    'dashboard',
    'https://evil.example/phish',
    '//evil.example/phish',
    '/\\evil.example/phish',
    '/.//evil.example/phish',
    '/safe/..//evil.example/phish',
    '/%2e//evil.example/phish',
    'javascript:alert(1)',
  ])('falls back to the default route for unsafe redirect %j', (candidate) => {
    expect(getSafeRedirect(candidate)).toBe(FALLBACK_REDIRECT);
  });
});
