import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { requireAuthMiddleware } from '@/features/auth/middleware';
import {
  createMyCheckoutSession,
  createMyPortalSession,
  getMyBillingSummary,
  syncMyBillingState,
} from '@/features/billing/server';
import { withUserFacingErrors } from '@/lib/errors';

const createCheckoutInputSchema = z.object({
  product: z.enum(['pro_monthly', 'pro_annual']),
});

export const getBillingSummary = createServerFn({ method: 'GET' })
  .middleware([requireAuthMiddleware])
  .handler(async ({ context: { auth } }) => getMyBillingSummary(auth.userId));

export const createCheckoutSession = createServerFn({ method: 'POST' })
  .middleware([requireAuthMiddleware])
  .validator(createCheckoutInputSchema)
  .handler(async ({ context: { auth }, data }) =>
    withUserFacingErrors('Couldn’t start checkout. Try again.', () =>
      createMyCheckoutSession({ userId: auth.userId, product: data.product }),
    ),
  );

export const createPortalSession = createServerFn({ method: 'POST' })
  .middleware([requireAuthMiddleware])
  .handler(async ({ context: { auth } }) =>
    withUserFacingErrors('Couldn’t open the billing portal. Try again.', () =>
      createMyPortalSession({ userId: auth.userId }),
    ),
  );

export const syncBillingState = createServerFn({ method: 'POST' })
  .middleware([requireAuthMiddleware])
  .handler(async ({ context: { auth } }) =>
    withUserFacingErrors('Couldn’t refresh billing status. Try again.', () => syncMyBillingState(auth.userId)),
  );
