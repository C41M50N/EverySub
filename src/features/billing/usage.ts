import type { BillingUsage } from '@/features/billing/server';
import type { PlanLimits } from '@/features/plans/config';

export type BillingUsageMeterKey = 'collections' | 'subscriptions' | 'webhookDestinations' | 'smartImports';

export type BillingUsageMeter = {
  key: BillingUsageMeterKey;
  label: string;
  used: number;
  limit: number;
  percent: number;
  atLimit: boolean;
  statusLabel: string | null;
};

function createMeter(key: BillingUsageMeterKey, label: string, used: number, limit: number): BillingUsageMeter {
  const atLimit = limit > 0 && used >= limit;
  const percent = limit > 0 ? Math.min(100, Math.max(0, Math.round((used / limit) * 100))) : 0;

  return {
    key,
    label,
    used,
    limit,
    percent,
    atLimit,
    statusLabel: atLimit ? 'At limit' : null,
  };
}

export function buildBillingUsageMeters(limits: PlanLimits, usage: BillingUsage): BillingUsageMeter[] {
  if (limits.tier === 'free') {
    return [
      createMeter('collections', 'Collections', usage.collections, limits.maxCollections),
      createMeter('subscriptions', 'Subscriptions', usage.subscriptions, limits.maxSubscriptionsPerCollection),
      createMeter(
        'smartImports',
        'Smart imports (one-time)',
        usage.smartImportsUsed,
        limits.smartImport.lifetimeSuccesses ?? 0,
      ),
    ];
  }

  return [
    createMeter('collections', 'Collections', usage.collections, limits.maxCollections),
    createMeter('subscriptions', 'Subscriptions', usage.subscriptions, limits.maxSubscriptions),
    createMeter(
      'webhookDestinations',
      'Webhook & Discord destinations',
      usage.webhookDestinations,
      limits.maxWebhookDestinations,
    ),
    createMeter(
      'smartImports',
      'Smart imports (30 days)',
      usage.smartImportsUsed,
      limits.smartImport.monthlySuccesses ?? 0,
    ),
  ];
}
