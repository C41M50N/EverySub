import { createFileRoute } from '@tanstack/react-router';

import { handleMcpHttpRequest } from '@/features/mcp/http';

export const Route = createFileRoute('/mcp')({
  server: {
    handlers: {
      GET: ({ request }: { request: Request }) => handleMcpHttpRequest(request),
      POST: ({ request }: { request: Request }) => handleMcpHttpRequest(request),
      DELETE: ({ request }: { request: Request }) => handleMcpHttpRequest(request),
      OPTIONS: ({ request }: { request: Request }) => handleMcpHttpRequest(request),
    },
  },
});
