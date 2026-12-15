import { createFileRoute } from '@tanstack/react-router';

import { handleHealthCheck } from '@/lib/health';

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: () => handleHealthCheck({ method: 'GET' }),
      HEAD: () => handleHealthCheck({ method: 'HEAD' }),
    },
  },
});
