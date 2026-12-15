export const FALLBACK_REDIRECT = '/dashboard';
const PLACEHOLDER_ORIGIN = 'https://placeholder.invalid';

export function getSafeRedirect(redirectTo?: string): string {
  if (!redirectTo || !redirectTo.startsWith('/')) {
    return FALLBACK_REDIRECT;
  }

  try {
    // Resolve via URL to catch tricks like "/\evil.com" that browsers normalize to "//evil.com".
    const url = new URL(redirectTo, PLACEHOLDER_ORIGIN);

    if (url.origin !== PLACEHOLDER_ORIGIN || !url.pathname.startsWith('/') || url.pathname.startsWith('//')) {
      return FALLBACK_REDIRECT;
    }

    return url.pathname + url.search + url.hash;
  } catch {
    return FALLBACK_REDIRECT;
  }
}
