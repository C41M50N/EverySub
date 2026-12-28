import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { requireAuthMiddleware } from '@/features/auth/middleware';
import { disconnectMyMcpClient, getMyMcpSettings } from '@/features/mcp/connections';
import { withUserFacingErrors } from '@/lib/errors';

const disconnectMcpClientInputSchema = z.object({
  clientId: z.string().trim().min(1).max(2048),
});

export const getMcpSettings = createServerFn({ method: 'GET' })
  .middleware([requireAuthMiddleware])
  .handler(async ({ context: { auth } }) => getMyMcpSettings({ userId: auth.userId }));

export const disconnectMcpClient = createServerFn({ method: 'POST' })
  .middleware([requireAuthMiddleware])
  .validator(disconnectMcpClientInputSchema)
  .handler(async ({ context: { auth }, data }) =>
    withUserFacingErrors('Failed to disconnect MCP client', () =>
      disconnectMyMcpClient({ userId: auth.userId, clientId: data.clientId }),
    ),
  );
