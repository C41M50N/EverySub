import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequestUrl } from '@tanstack/react-start/server';

/**
 * Reads the raw query string directly from the HTTP request on the server or
 * `window.location.search` on the client, bypassing TanStack Router's search
 * serializer (which collapses repeated `ba_param` keys into a JSON array and
 * breaks Better Auth's signed OAuth query verification).
 */
export const getRawLocationSearch = createIsomorphicFn()
  .server(() => getRequestUrl().search)
  .client(() => window.location.search);
