import type { models } from '@polar-sh/sdk/2027-01';

import { POLAR_PRO_BENEFIT_KEY } from '@/features/billing/polar';
import type { BillingInterval, BillingPlan } from '@/lib/db/billing-schema';

export type SyncedBillingSnapshot = {
  polarCustomerId: string;
  plan: BillingPlan;
  subscriptionId: string | null;
  subscriptionStatus: string | null;
  billingInterval: BillingInterval | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
};

function toBillingInterval(interval: models.RecurringInterval): BillingInterval | null {
  if (interval === 'month' || interval === 'year') {
    return interval;
  }

  return null;
}

function parseTimestamp(value: string): Date | null {
  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function pickPrimarySubscription(
  subscriptions: readonly models.CustomerStateSubscription[],
): models.CustomerStateSubscription | null {
  if (subscriptions.length === 0) {
    return null;
  }

  return [...subscriptions].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'active' ? -1 : 1;
    }

    return Date.parse(b.current_period_end) - Date.parse(a.current_period_end);
  })[0];
}

export function deriveBillingSnapshot(state: models.CustomerState): SyncedBillingSnapshot {
  const hasProBenefit = state.granted_benefits.some((grant) => grant.external_benefit_id === POLAR_PRO_BENEFIT_KEY);
  const subscription = pickPrimarySubscription(state.active_subscriptions);
  const plan: BillingPlan = hasProBenefit || subscription !== null ? 'pro' : 'free';

  return {
    polarCustomerId: state.id,
    plan,
    subscriptionId: subscription?.id ?? null,
    subscriptionStatus: subscription?.status ?? null,
    billingInterval: subscription ? toBillingInterval(subscription.recurring_interval) : null,
    currentPeriodEnd: subscription ? parseTimestamp(subscription.current_period_end) : null,
    cancelAtPeriodEnd: subscription?.cancel_at_period_end ?? false,
  };
}
