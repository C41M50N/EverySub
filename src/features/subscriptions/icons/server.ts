import { ENV } from 'varlock/env';

export type BrandSearchResult = {
  name: string;
  domain: string;
  logoUrl: string;
};

type LogoDevSearchItem = {
  name?: string;
  domain?: string;
  logo_url?: string;
};

/** Returns `[]` when unconfigured or on API failure so the icon picker degrades to manual entry. */
export async function searchBrands(query: string): Promise<BrandSearchResult[]> {
  const token = ENV.LOGO_DEV_SECRET_KEY;
  const trimmed = query.trim();

  if (!token || trimmed.length === 0) {
    return [];
  }

  const url = new URL('https://api.logo.dev/search');
  url.searchParams.set('q', trimmed);

  let items: LogoDevSearchItem[];

  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2_000),
    });

    if (!response.ok) {
      return [];
    }

    const parsed: unknown = await response.json();

    if (!Array.isArray(parsed)) {
      return [];
    }

    items = parsed as LogoDevSearchItem[];
  } catch {
    return [];
  }

  return items
    .filter((item): item is LogoDevSearchItem & { domain: string } => Boolean(item.domain))
    .map((item) => ({
      name: item.name ?? item.domain,
      domain: item.domain,
      logoUrl: item.logo_url ?? '',
    }));
}
