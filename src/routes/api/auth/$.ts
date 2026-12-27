import { createFileRoute } from '@tanstack/react-router';

import { handleAuthRouteRequest } from '@/features/mcp/discovery';

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }: { request: Request }) => handleAuthRouteRequest(request),
      POST: ({ request }: { request: Request }) => handleAuthRouteRequest(request),
      DELETE: ({ request }: { request: Request }) => handleAuthRouteRequest(request),
      OPTIONS: ({ request }: { request: Request }) => handleAuthRouteRequest(request),
    },
  },
});
