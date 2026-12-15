import { ENV } from 'varlock/env';

export function buildLogoImageUrl(domain: string, size = 64): string | null {
  const token = ENV.LOGO_DEV_PUBLISHABLE_KEY;
  const trimmed = domain.trim();

  if (!token || trimmed.length === 0) {
    return null;
  }

  const url = new URL(`https://img.logo.dev/${encodeURIComponent(trimmed)}`);
  url.searchParams.set('token', token);
  url.searchParams.set('size', String(size));
  url.searchParams.set('format', 'png');
  url.searchParams.set('retina', 'true');
  // Return 404 instead of logo.dev's monogram so <img> onError triggers our initials fallback.
  url.searchParams.set('fallback', '404');

  return url.toString();
}

export function initialsFromName(name: string): string {
  const trimmed = name.trim();

  if (trimmed.length === 0) {
    return '?';
  }

  const words = trimmed.split(/\s+/).slice(0, 2);
  const initials = words.map((word) => word[0]).join('');

  return initials.toUpperCase();
}
