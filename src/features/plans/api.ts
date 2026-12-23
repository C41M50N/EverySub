import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { requireAuthMiddleware } from '@/features/auth/middleware';
import { PLAN_TIERS } from '@/features/plans/config';
import { DEV_PLAN_COOKIE, getMyPlanSummary } from '@/features/plans/server';

const setDevPlanInputSchema = z.object({
  tier: z.enum(PLAN_TIERS),
});

export const getPlan = createServerFn({ method: 'GET' })
  .middleware([requireAuthMiddleware])
  .handler(async ({ context: { auth } }) => getMyPlanSummary(auth.userId));

export const setDevPlan = createServerFn({ method: 'POST' })
  .middleware([requireAuthMiddleware])
  .validator(setDevPlanInputSchema)
  .handler(async ({ data }) => {
    if (!import.meta.env?.DEV) {
      throw new Error('Only available in development');
    }

    const { setCookie } = await import('@tanstack/react-start/server');
    setCookie(DEV_PLAN_COOKIE, data.tier, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    });

    return { tier: data.tier };
  });
