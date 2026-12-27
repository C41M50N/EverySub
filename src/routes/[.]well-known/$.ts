import { createFileRoute } from '@tanstack/react-router';

import { handleWellKnownRequest } from '@/features/mcp/discovery';

export const Route = createFileRoute('/.well-known/$')({
  server: {
    handlers: {
      GET: ({ request }: { request: Request }) => handleWellKnownRequest(request),
      HEAD: ({ request }: { request: Request }) => handleWellKnownRequest(request),
      OPTIONS: ({ request }: { request: Request }) => handleWellKnownRequest(request),
    },
  },
});
