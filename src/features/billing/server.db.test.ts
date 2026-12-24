import { PolarClientError } from '@polar-sh/sdk';
import type { models, webhooks } from '@polar-sh/sdk/2027-01';
import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';

import {
  createMyCheckoutSession,
  createMyPortalSession,
  handlePolarWebhookEvent,
  syncMyBillingState,
  type PolarClient,
} from '@/features/billing/server';
import { getSyncedUserPlan, getSyncedUserPlans } from '@/features/plans/server';
import { db } from '@/lib/db';
import { billingAccountTable, polarWebhookEventTable } from '@/lib/db/billing-schema';
import { seedAccount } from '@/test/db';

function makeStateChangedEvent(input: {
  userId: string;
  customerId?: string;
  timestamp: string;
  apiVersion?: string;
  pro?: boolean;
  interval?: 'month' | 'year';
  cancelAtPeriodEnd?: boolean;
}): webhooks.WebhookCustomerStateChangedPayload {
  const pro = input.pro ?? true;
  const interval = input.interval ?? 'year';
  const state: models.CustomerStateIndividual = {
    id: input.customerId ?? `cus_${input.userId}`,
    created_at: '2026-10-01T00:00:00Z',
    modified_at: null,
    metadata: {},
    external_id: input.userId,
    email: `${input.userId}@example.com`,
    email_verified: true,
    type: 'individual',
    name: 'Test User',
    billing_name: null,
    billing_address: null,
    tax_id: null,
    organization_id: 'org_test',
    deleted_at: null,
    first_user_event_at: null,
    avatar_url: null,
    active_subscriptions: pro
      ? [
          {
            id: `sub_${input.userId}`,
            created_at: '2026-10-01T00:00:00Z',
            modified_at: null,
            metadata: {},
            status: 'active',
            amount: interval === 'year' ? 3600 : 400,
            currency: 'usd',
            recurring_interval: interval,
            current_period_start: '2026-10-01T00:00:00Z',
            current_period_end: '2027-10-01T00:00:00Z',
            trial_start: null,
            trial_end: null,
            cancel_at_period_end: input.cancelAtPeriodEnd ?? false,
            canceled_at: null,
            started_at: '2026-10-01T00:00:00Z',
            ends_at: null,
            product_id: 'prod_1',
            external_product_id: interval === 'year' ? 'pro_annual' : 'pro_monthly',
            discount_id: null,
            seats: null,
            units: null,
            meters: [],
          },
        ]
      : [],
    granted_benefits: pro
      ? [
          {
            id: 'grant_1',
            created_at: '2026-10-01T00:00:00Z',
            modified_at: null,
            granted_at: '2026-10-01T00:00:00Z',
            benefit_id: 'ben_pro',
            external_benefit_id: 'pro',
            member_id: null,
            external_member_id: null,
            benefit_type: 'feature_flag',
            benefit_metadata: {},
            properties: {},
          },
        ]
      : [],
    active_meters: [],
  };

  return {
    type: 'customer.state_changed',
    timestamp: input.timestamp,
    organization_id: 'org_test',
    external_organization_id: null,
    api_version: input.apiVersion ?? '2027-01',
    data: state,
  };
}

it('syncs Pro upgrades, deduplicates webhooks, ignores out-of-order events, and downgrades cleanly', async () => {
  const alice = await seedAccount();
  const bob = await seedAccount();

  expect(await getSyncedUserPlan(alice.userId)).toBe('free');

  const upgrade = makeStateChangedEvent({
    userId: alice.userId,
    timestamp: '2026-10-02T12:00:00.123900Z',
    pro: true,
    interval: 'year',
  });
  expect(await handlePolarWebhookEvent('wh_1', upgrade)).toBe('processed');
  expect(await handlePolarWebhookEvent('wh_1', upgrade)).toBe('duplicate');

  expect(await getSyncedUserPlan(alice.userId)).toBe('pro');
  expect(await getSyncedUserPlans([alice.userId, bob.userId])).toEqual(
    new Map([
      [alice.userId, 'pro'],
      [bob.userId, 'free'],
    ]),
  );

  // An older event within the same millisecond must not overwrite the newer Pro state.
  const staleMicrosecondDowngrade = makeStateChangedEvent({
    userId: alice.userId,
    timestamp: '2026-10-02T12:00:00.123100Z',
    pro: false,
  });
  expect(await handlePolarWebhookEvent('wh_stale', staleMicrosecondDowngrade)).toBe('processed');
  expect(await getSyncedUserPlan(alice.userId)).toBe('pro');

  // Pre-2027-01 payloads lack external_benefit_id and must be rejected before persistence.
  const legacyVersion = makeStateChangedEvent({
    userId: alice.userId,
    timestamp: '2026-10-03T00:00:00Z',
    apiVersion: '2026-10',
    pro: false,
  });
  expect(await handlePolarWebhookEvent('wh_legacy', legacyVersion)).toBe('unsupported_version');
  expect(await getSyncedUserPlan(alice.userId)).toBe('pro');

  const downgrade = makeStateChangedEvent({
    userId: alice.userId,
    timestamp: '2026-11-01T00:00:00Z',
    pro: false,
  });
  expect(await handlePolarWebhookEvent('wh_down', downgrade)).toBe('processed');
  expect(await getSyncedUserPlan(alice.userId)).toBe('free');

  const [row] = await db.select().from(billingAccountTable).where(eq(billingAccountTable.userId, alice.userId));
  expect(row).toMatchObject({
    polarCustomerId: `cus_${alice.userId}`,
    plan: 'free',
    subscriptionId: null,
    billingInterval: null,
  });

  const unknownUserEvent = makeStateChangedEvent({
    userId: 'nonexistent_user',
    timestamp: '2026-11-02T00:00:00Z',
    pro: true,
  });
  expect(await handlePolarWebhookEvent('wh_unknown', unknownUserEvent)).toBe('processed');
  expect(await db.select().from(polarWebhookEventTable)).toHaveLength(4);
});

it('creates checkouts with product order, blocks duplicate Pro checkouts, opens portal, and syncs live state', async () => {
  const alice = await seedAccount();
  const createCheckout = vi.fn().mockResolvedValue({ url: 'https://sandbox.polar.sh/checkout/chk_1' });
  const createSession = vi.fn().mockResolvedValue({ customer_portal_url: 'https://sandbox.polar.sh/portal/ses_1' });
  const getStateExternal = vi.fn();

  const polarClient = {
    checkouts: { create: createCheckout },
    customerSessions: { create: createSession },
    customers: { getStateExternal },
  } as unknown as PolarClient;

  const checkout = await createMyCheckoutSession({
    userId: alice.userId,
    product: 'pro_annual',
    polarClient,
  });
  expect(checkout).toEqual({ url: 'https://sandbox.polar.sh/checkout/chk_1' });
  expect(createCheckout).toHaveBeenCalledWith(
    expect.objectContaining({
      external_products: ['pro_annual', 'pro_monthly'],
      external_customer_id: alice.userId,
      success_url: 'http://localhost:3000/settings/billing?checkout=success',
      return_url: 'http://localhost:3000/settings/billing',
    }),
  );

  // Syncing before the customer exists in Polar tolerates 404 cleanly.
  getStateExternal.mockRejectedValueOnce(new PolarClientError(404, { detail: 'Not found' }));
  await syncMyBillingState(alice.userId, { polarClient, now: new Date('2026-10-02T10:00:00Z') });
  expect(await getSyncedUserPlan(alice.userId)).toBe('free');

  // Portal before any Polar customer maps 404 to a user-facing error.
  createSession.mockRejectedValueOnce(new PolarClientError(404, { detail: 'Not found' }));
  await expect(createMyPortalSession({ userId: alice.userId, polarClient })).rejects.toThrow(
    'No billing account found yet.',
  );

  const liveEvent = makeStateChangedEvent({
    userId: alice.userId,
    timestamp: '2026-10-02T12:00:00Z',
    pro: true,
    interval: 'month',
  });
  getStateExternal.mockResolvedValueOnce(liveEvent.data);
  // App clock runs 5 minutes ahead of Polar to verify live refresh doesn't advance the webhook watermark.
  await syncMyBillingState(alice.userId, { polarClient, now: new Date('2026-10-02T12:05:00Z') });
  expect(await getSyncedUserPlan(alice.userId)).toBe('pro');

  await expect(createMyCheckoutSession({ userId: alice.userId, product: 'pro_monthly', polarClient })).rejects.toThrow(
    'You already have an active Pro subscription. Switch plans in the billing portal.',
  );

  const portal = await createMyPortalSession({ userId: alice.userId, polarClient });
  expect(portal).toEqual({ url: 'https://sandbox.polar.sh/portal/ses_1' });
  expect(createSession).toHaveBeenLastCalledWith({
    customer_id: `cus_${alice.userId}`,
    return_url: 'http://localhost:3000/settings/billing',
  });

  const laterCancel = makeStateChangedEvent({
    userId: alice.userId,
    timestamp: '2026-10-02T12:01:00Z',
    pro: false,
  });
  expect(await handlePolarWebhookEvent('wh_after_sync', laterCancel)).toBe('processed');
  expect(await getSyncedUserPlan(alice.userId)).toBe('free');
});
