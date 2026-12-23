import { ENV } from 'varlock/env';

import { getPlanLimits, isPlanTier, type PlanLimits, type PlanTier } from '@/features/plans/config';

export const DEV_PLAN_COOKIE = 'everysub_dev_plan';

export type PlanSummary = {
  tier: PlanTier;
  limits: PlanLimits;
};

export function getDefaultPlan(): PlanTier {
  const configured = ENV.DEFAULT_PLAN?.trim().toLowerCase();

  if (isPlanTier(configured)) {
    return configured;
  }

  // Defaults to Pro until Polar billing replaces `getUserPlan` so existing
  // production accounts keep notifications and collections working.
  return 'pro';
}

async function readDevPlanOverride(): Promise<PlanTier | null> {
  // Outside Vite (scheduled jobs, Playwright fixtures), `import.meta.env` is undefined.
  if (!import.meta.env?.DEV) {
    return null;
  }

  try {
    const { getCookie } = await import('@tanstack/react-start/server');
    const cookie = getCookie(DEV_PLAN_COOKIE);

    return isPlanTier(cookie) ? cookie : null;
  } catch {
    return null;
  }
}

/**
 * Resolves the active plan tier for a user.
 * Replaced by Polar subscription lookup in the billing PR.
 */
export async function getUserPlan(_userId: string): Promise<PlanTier> {
  return (await readDevPlanOverride()) ?? getDefaultPlan();
}

/**
 * Batch plan lookup for background jobs so Polar can resolve many users at once.
 */
export async function getUserPlans(userIds: readonly string[]): Promise<Map<string, PlanTier>> {
  const defaultPlan = getDefaultPlan();
  const plans = new Map<string, PlanTier>();

  for (const userId of userIds) {
    plans.set(userId, defaultPlan);
  }

  return plans;
}

export async function getMyPlanSummary(userId: string, plan?: PlanTier): Promise<PlanSummary> {
  const tier = plan ?? (await getUserPlan(userId));

  return { tier, limits: getPlanLimits(tier) };
}
