import { describe, expect, it } from 'vitest';

import { buildBillingUsageMeters } from '@/features/billing/usage';
import { PLAN_LIMITS } from '@/features/plans/config';

describe('buildBillingUsageMeters', () => {
  it('builds Free meters without webhook destinations, flags limits, and clamps over-limit usage to 100%', () => {
    const meters = buildBillingUsageMeters(PLAN_LIMITS.free, {
      collections: 1,
      subscriptions: 14,
      webhookDestinations: 3,
      smartImportsUsed: 0,
      smartImportsWindow: 'lifetime',
    });

    expect(meters).toEqual([
      {
        key: 'collections',
        label: 'Collections',
        used: 1,
        limit: 1,
        percent: 100,
        atLimit: true,
        statusLabel: 'At limit',
      },
      {
        key: 'subscriptions',
        label: 'Subscriptions',
        used: 14,
        limit: 500,
        percent: 3,
        atLimit: false,
        statusLabel: null,
      },
      {
        key: 'smartImports',
        label: 'Smart imports (one-time)',
        used: 0,
        limit: 2,
        percent: 0,
        atLimit: false,
        statusLabel: null,
      },
    ]);

    const downgraded = buildBillingUsageMeters(PLAN_LIMITS.free, {
      collections: 2,
      subscriptions: 0,
      webhookDestinations: 0,
      smartImportsUsed: 2,
      smartImportsWindow: 'lifetime',
    });

    expect(downgraded[0]).toEqual({
      key: 'collections',
      label: 'Collections',
      used: 2,
      limit: 1,
      percent: 100,
      atLimit: true,
      statusLabel: 'At limit',
    });
    expect(downgraded[2]).toEqual({
      key: 'smartImports',
      label: 'Smart imports (one-time)',
      used: 2,
      limit: 2,
      percent: 100,
      atLimit: true,
      statusLabel: 'At limit',
    });
  });

  it('builds Pro meters including webhook destinations, account subscription cap, and zero-limit safety', () => {
    const meters = buildBillingUsageMeters(PLAN_LIMITS.pro, {
      collections: 3,
      subscriptions: 125,
      webhookDestinations: 10,
      smartImportsUsed: 5,
      smartImportsWindow: 'month',
    });

    expect(meters).toEqual([
      {
        key: 'collections',
        label: 'Collections',
        used: 3,
        limit: 25,
        percent: 12,
        atLimit: false,
        statusLabel: null,
      },
      {
        key: 'subscriptions',
        label: 'Subscriptions',
        used: 125,
        limit: 500,
        percent: 25,
        atLimit: false,
        statusLabel: null,
      },
      {
        key: 'webhookDestinations',
        label: 'Webhook & Discord destinations',
        used: 10,
        limit: 10,
        percent: 100,
        atLimit: true,
        statusLabel: 'At limit',
      },
      {
        key: 'smartImports',
        label: 'Smart imports (30 days)',
        used: 5,
        limit: 15,
        percent: 33,
        atLimit: false,
        statusLabel: null,
      },
    ]);

    const zeroLimit = buildBillingUsageMeters(
      { ...PLAN_LIMITS.pro, smartImport: { ...PLAN_LIMITS.pro.smartImport, monthlySuccesses: null } },
      {
        collections: 0,
        subscriptions: 0,
        webhookDestinations: 0,
        smartImportsUsed: 2,
        smartImportsWindow: 'month',
      },
    );

    expect(zeroLimit[3]).toEqual({
      key: 'smartImports',
      label: 'Smart imports (30 days)',
      used: 2,
      limit: 0,
      percent: 0,
      atLimit: false,
      statusLabel: null,
    });
  });
});
