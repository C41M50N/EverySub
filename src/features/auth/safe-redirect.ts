export const FALLBACK_REDIRECT = '/dashboard';
const PLACEHOLDER_ORIGIN = 'https://placeholder.invalid';

/**
 * Allows only same-origin rooted paths so a crafted login link cannot send the
 * user off-site. Resolving through `URL` catches tricks like `/\evil.com` that
 * browsers normalize to `//evil.com`.
 */
export function getSafeRedirect(redirectTo?: string): string {
  if (!redirectTo || !redirectTo.startsWith('/')) {
    return FALLBACK_REDIRECT;
  }

  try {
    const url = new URL(redirectTo, PLACEHOLDER_ORIGIN);

    if (url.origin !== PLACEHOLDER_ORIGIN || !url.pathname.startsWith('/') || url.pathname.startsWith('//')) {
      return FALLBACK_REDIRECT;
    }

    return url.pathname + url.search + url.hash;
  } catch {
    return FALLBACK_REDIRECT;
  }
}
