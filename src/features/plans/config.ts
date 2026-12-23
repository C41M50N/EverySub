export const PLAN_TIERS = ['free', 'pro'] as const;

export type PlanTier = (typeof PLAN_TIERS)[number];

export const PLAN_PRICING = {
  free: {
    monthlyPriceUsd: 0,
  },
  pro: {
    monthlyPriceUsd: 4,
    annualPriceUsd: 36,
    annualSavingsUsd: 12,
    annualDiscountPercent: 25,
  },
} as const;

export type SmartImportPlanLimits = {
  /** Total successful smart imports allowed across the account's lifetime (`null` when billed monthly instead). */
  lifetimeSuccesses: number | null;
  /** Successful smart imports allowed in a rolling 30-day period (`null` when capped by lifetime instead). */
  monthlySuccesses: number | null;
  /** Rolling 24-hour burst guardrail on successful runs. */
  dailySuccesses: number;
  /** Rolling 24-hour burst guardrail on total attempts of any status. */
  dailyAttempts: number;
};

export type PlanLimits = {
  tier: PlanTier;
  label: string;
  maxCollections: number;
  maxSubscriptions: number;
  maxSubscriptionsPerCollection: number;
  maxCategoriesPerCollection: number;
  notificationsEnabled: boolean;
  /** Webhook and Discord destinations combined; account email is separately limited to one. */
  maxWebhookDestinations: number;
  maxTestNotificationsPerHour: number;
  smartImport: SmartImportPlanLimits;
};

export const PLAN_LIMITS: Record<PlanTier, PlanLimits> = {
  free: {
    tier: 'free',
    label: 'Free',
    maxCollections: 1,
    maxSubscriptions: 500,
    maxSubscriptionsPerCollection: 250,
    maxCategoriesPerCollection: 50,
    notificationsEnabled: false,
    maxWebhookDestinations: 0,
    maxTestNotificationsPerHour: 0,
    smartImport: {
      lifetimeSuccesses: 2,
      monthlySuccesses: null,
      dailySuccesses: 2,
      dailyAttempts: 10,
    },
  },
  pro: {
    tier: 'pro',
    label: 'Pro',
    maxCollections: 25,
    maxSubscriptions: 500,
    maxSubscriptionsPerCollection: 250,
    maxCategoriesPerCollection: 50,
    notificationsEnabled: true,
    maxWebhookDestinations: 10,
    maxTestNotificationsPerHour: 15,
    smartImport: {
      lifetimeSuccesses: null,
      monthlySuccesses: 15,
      dailySuccesses: 5,
      dailyAttempts: 15,
    },
  },
};

export const NOTIFICATIONS_PRO_MESSAGE = 'Notifications are included with Pro.';

export function isPlanTier(value: string | null | undefined): value is PlanTier {
  return value === 'free' || value === 'pro';
}

export function getPlanLimits(plan: PlanTier): PlanLimits {
  return PLAN_LIMITS[plan];
}

export function getCollectionLimitMessage(plan: PlanTier): string {
  const { maxCollections } = getPlanLimits(plan);

  if (plan === 'free') {
    const proMax = PLAN_LIMITS.pro.maxCollections;

    return `The Free plan includes ${maxCollections} ${maxCollections === 1 ? 'collection' : 'collections'}. Upgrade to Pro for up to ${proMax} collections.`;
  }

  return `You can have up to ${maxCollections} collections.`;
}

export function getAccountSubscriptionLimitMessage(limit: number): string {
  return `You can track up to ${limit} subscriptions per account.`;
}

export function getCollectionSubscriptionLimitMessage(limit: number): string {
  return `A collection can hold up to ${limit} subscriptions.`;
}

export function getCategoryLimitMessage(limit: number): string {
  return `A collection can have up to ${limit} categories.`;
}

export function getWebhookDestinationLimitMessage(limit: number): string {
  return `You can add up to ${limit} webhook and Discord destinations.`;
}

export function getTestNotificationRateLimitMessage(limit: number): string {
  return `You’ve reached the hourly limit of ${limit} test notifications. Try again later.`;
}
