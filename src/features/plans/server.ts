import { eq, inArray } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { isPolarConfigured } from '@/features/billing/polar';
import { getPlanLimits, isPlanTier, type PlanLimits, type PlanTier } from '@/features/plans/config';
import { db } from '@/lib/db';
import { billingAccountTable } from '@/lib/db/billing-schema';
import { isDev } from '@/lib/env';

export const DEV_PLAN_COOKIE = 'everysub_dev_plan';

export type PlanSummary = {
  tier: PlanTier;
  limits: PlanLimits;
  polarConfigured: boolean;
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

function readCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');

    if (separator === -1) {
      continue;
    }

    if (part.slice(0, separator).trim() === name) {
      const rawValue = part.slice(separator + 1).trim();

      try {
        return decodeURIComponent(rawValue);
      } catch {
        return null;
      }
    }
  }

  return null;
}

async function readDevPlanOverride(headers?: Headers): Promise<PlanTier | null> {
  if (!isDev()) {
    return null;
  }

  const fromHeaders = readCookieValue(headers?.get('cookie'), DEV_PLAN_COOKIE);

  if (isPlanTier(fromHeaders)) {
    return fromHeaders;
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

export async function getUserPlan(userId: string, headers?: Headers): Promise<PlanTier> {
  if (isPolarConfigured()) {
    return getSyncedUserPlan(userId);
  }

  return (await readDevPlanOverride(headers)) ?? getDefaultPlan();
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

  return { tier, limits: getPlanLimits(tier), polarConfigured: isPolarConfigured() };
}
