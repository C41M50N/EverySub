import { eq, inArray } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { isPolarConfigured } from '@/features/billing/polar';
import { getPlanLimits, isPlanTier, type PlanLimits, type PlanTier } from '@/features/plans/config';
import { db } from '@/lib/db';
import { billingAccountTable } from '@/lib/db/billing-schema';

export const DEV_PLAN_COOKIE = 'everysub_dev_plan';

export type PlanSummary = {
  tier: PlanTier;
  limits: PlanLimits;
};

function getDefaultPlan(): PlanTier {
  const configured = ENV.DEFAULT_PLAN?.trim().toLowerCase();

  if (isPlanTier(configured)) {
    return configured;
  }

  // Defaults to Pro when Polar billing is unconfigured so local dev and
  // single-user deployments keep notifications and collections working.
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

export async function getSyncedUserPlan(userId: string): Promise<PlanTier> {
  const [account] = await db
    .select({ plan: billingAccountTable.plan })
    .from(billingAccountTable)
    .where(eq(billingAccountTable.userId, userId))
    .limit(1);

  return account?.plan ?? 'free';
}

export async function getSyncedUserPlans(userIds: readonly string[]): Promise<Map<string, PlanTier>> {
  const plans = new Map<string, PlanTier>();

  if (userIds.length === 0) {
    return plans;
  }

  const rows = await db
    .select({ userId: billingAccountTable.userId, plan: billingAccountTable.plan })
    .from(billingAccountTable)
    .where(inArray(billingAccountTable.userId, [...userIds]));

  for (const userId of userIds) {
    plans.set(userId, 'free');
  }

  for (const row of rows) {
    plans.set(row.userId, row.plan);
  }

  return plans;
}

export async function getUserPlan(userId: string): Promise<PlanTier> {
  const devOverride = await readDevPlanOverride();

  if (devOverride) {
    return devOverride;
  }

  if (!isPolarConfigured()) {
    return getDefaultPlan();
  }

  return getSyncedUserPlan(userId);
}

export async function getUserPlans(userIds: readonly string[]): Promise<Map<string, PlanTier>> {
  if (userIds.length === 0) {
    return new Map();
  }

  if (!isPolarConfigured()) {
    const defaultPlan = getDefaultPlan();
    const plans = new Map<string, PlanTier>();

    for (const userId of userIds) {
      plans.set(userId, defaultPlan);
    }

    return plans;
  }

  return getSyncedUserPlans(userIds);
}

export async function getMyPlanSummary(userId: string, plan?: PlanTier): Promise<PlanSummary> {
  const tier = plan ?? (await getUserPlan(userId));

  return { tier, limits: getPlanLimits(tier) };
}
