import type { models } from '@polar-sh/sdk/2027-01';
import { describe, expect, it } from 'vitest';

import { deriveBillingSnapshot } from '@/features/billing/state';

import polarConfig from '../../../polar.config';

function makeCustomerState(overrides: Partial<models.CustomerStateIndividual> = {}): models.CustomerStateIndividual {
  return {
    id: 'cus_123',
    created_at: '2026-10-01T00:00:00Z',
    modified_at: null,
    metadata: {},
    external_id: 'usr_123',
    email: 'alice@example.com',
    email_verified: true,
    type: 'individual',
    name: 'Alice',
    billing_name: null,
    billing_address: null,
    tax_id: null,
    organization_id: 'org_123',
    deleted_at: null,
    first_user_event_at: null,
    avatar_url: null,
    active_subscriptions: [],
    granted_benefits: [],
    active_meters: [],
    ...overrides,
  };
}

function makeSubscription(overrides: Partial<models.CustomerStateSubscription> = {}): models.CustomerStateSubscription {
  return {
    id: 'sub_1',
    created_at: '2026-10-01T00:00:00Z',
    modified_at: null,
    metadata: {},
    status: 'active',
    amount: 400,
    currency: 'usd',
    recurring_interval: 'month',
    current_period_start: '2026-10-01T00:00:00Z',
    current_period_end: '2026-11-01T00:00:00Z',
    trial_start: null,
    trial_end: null,
    cancel_at_period_end: false,
    canceled_at: null,
    started_at: '2026-10-01T00:00:00Z',
    ends_at: null,
    product_id: 'prod_1',
    external_product_id: 'pro_monthly',
    discount_id: null,
    seats: null,
    units: null,
    meters: [],
    ...overrides,
  };
}

function makeBenefitGrant(overrides: Partial<models.CustomerStateBenefitGrant> = {}): models.CustomerStateBenefitGrant {
  return {
    id: 'grant_1',
    created_at: '2026-10-01T00:00:00Z',
    modified_at: null,
    granted_at: '2026-10-01T00:00:00Z',
    benefit_id: 'ben_1',
    external_benefit_id: 'pro',
    member_id: null,
    external_member_id: null,
    benefit_type: 'feature_flag',
    benefit_metadata: {},
    properties: {},
    ...overrides,
  };
}

describe('deriveBillingSnapshot', () => {
  it('maps an active subscription and selects active over trialing with the latest period end', () => {
    const state = makeCustomerState({
      active_subscriptions: [
        makeSubscription({ id: 'sub_trial', status: 'trialing', current_period_end: '2027-01-01T00:00:00Z' }),
        makeSubscription({
          id: 'sub_annual',
          status: 'active',
          amount: 3600,
          recurring_interval: 'year',
          current_period_end: '2027-10-01T00:00:00Z',
          cancel_at_period_end: true,
        }),
      ],
      granted_benefits: [makeBenefitGrant()],
    });

    expect(deriveBillingSnapshot(state)).toEqual({
      polarCustomerId: 'cus_123',
      plan: 'pro',
      subscriptionId: 'sub_annual',
      subscriptionStatus: 'active',
      billingInterval: 'year',
      currentPeriodEnd: new Date('2027-10-01T00:00:00Z'),
      cancelAtPeriodEnd: true,
    });
  });

  it('keeps Pro when the pro benefit is granted without an active subscription and downgrades when both clear', () => {
    const graceOrComp = makeCustomerState({
      active_subscriptions: [],
      granted_benefits: [makeBenefitGrant({ external_benefit_id: 'pro' })],
    });
    expect(deriveBillingSnapshot(graceOrComp)).toEqual({
      polarCustomerId: 'cus_123',
      plan: 'pro',
      subscriptionId: null,
      subscriptionStatus: null,
      billingInterval: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    });

    const revoked = makeCustomerState({
      active_subscriptions: [],
      granted_benefits: [makeBenefitGrant({ external_benefit_id: 'other_flag' })],
    });
    expect(deriveBillingSnapshot(revoked)).toEqual({
      polarCustomerId: 'cus_123',
      plan: 'free',
      subscriptionId: null,
      subscriptionStatus: null,
      billingInterval: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    });
  });
});

describe('polar.config.ts', () => {
  it('serializes the expected USD prices, intervals, pro benefit, and renewal reminders', () => {
    const json = polarConfig.toJSON();

    expect(json.benefits).toEqual([{ external_id: 'pro', description: 'Pro', type: 'feature_flag' }]);
    expect(json.products).toMatchObject([
      {
        external_id: 'pro_monthly',
        recurring_interval: 'month',
        prices: [{ amount_type: 'fixed', price_currency: 'usd', price_amount: 400 }],
        benefits: ['pro'],
      },
      {
        external_id: 'pro_annual',
        recurring_interval: 'year',
        prices: [{ amount_type: 'fixed', price_currency: 'usd', price_amount: 3600 }],
        benefits: ['pro'],
      },
    ]);
    expect(json.settings?.customer_notifications?.send_renewal_reminder).toBe(true);
  });
});
