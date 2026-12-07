import { describe, expect, it } from 'vitest';

import { getSafeRedirect } from '@/features/auth/safe-redirect';

describe('getSafeRedirect', () => {
  it('keeps same-origin rooted paths with query strings and hashes', () => {
    expect(getSafeRedirect('/settings/notifications?remindersFor=col-1#email')).toBe(
      '/settings/notifications?remindersFor=col-1#email',
    );
  });

  it.each([
    undefined,
    'https://evil.example/phish',
    '//evil.example/phish',
    '/\\evil.example/phish',
    '/.//evil.example/phish',
  ])('falls back to /dashboard for unsafe redirect %j', (candidate) => {
    expect(getSafeRedirect(candidate)).toBe('/dashboard');
  });
});
