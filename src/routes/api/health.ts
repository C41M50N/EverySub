import { createFileRoute } from '@tanstack/react-router';

import { handleHealthCheck } from '@/lib/health';

/**
 * Deployment liveness check for Railway and monitors. Confirms the server is up
 * and can reach Postgres within a bounded timeout without leaking error or
 * infrastructure details to callers.
 */
export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: () => handleHealthCheck({ method: 'GET' }),
      HEAD: () => handleHealthCheck({ method: 'HEAD' }),
    },
  },
});
