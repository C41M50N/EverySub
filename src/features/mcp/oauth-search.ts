import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequestUrl } from '@tanstack/react-start/server';

/**
 * Bypasses TanStack Router's search serializer, which collapses repeated
 * `ba_param` keys into a JSON array and breaks Better Auth's signed OAuth query.
 */
export const getRawLocationSearch = createIsomorphicFn()
  .server(() => getRequestUrl().search)
  .client(() => window.location.search);
