import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { requireAuthMiddleware } from '@/features/auth/middleware';
import { getOAuthConsentDetails, getOAuthLoginPromptDetails } from '@/features/mcp/oauth';

const oauthSearchInputSchema = z.object({
  search: z.string().max(4096),
});

export const getOAuthLoginPrompt = createServerFn({ method: 'GET' })
  .validator(oauthSearchInputSchema)
  .handler(async ({ data }) => {
    return getOAuthLoginPromptDetails(data.search);
  });

export const getOAuthConsent = createServerFn({ method: 'GET' })
  .middleware([requireAuthMiddleware])
  .validator(oauthSearchInputSchema)
  .handler(async ({ context: { auth }, data }) => {
    return getOAuthConsentDetails({
      userId: auth.userId,
      rawSearch: data.search,
    });
  });
