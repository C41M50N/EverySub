import { EventEmitter } from 'node:events';
import type { RequestOptions } from 'node:https';

import { and, count, eq, sql } from 'drizzle-orm';
import { beforeEach, expect, it, vi } from 'vitest';

import { createMyCategory } from '@/features/categories/server';
import {
  createMyCollection,
  deleteMyCollection,
  duplicateMyCollection,
  listMyCollections,
  renameMyCollection,
} from '@/features/collections/server';
import { getMySmartImportUsage, startSmartImportRun } from '@/features/imports/server';
import { deliverDueNotifications } from '@/features/notifications/delivery';
import { scheduleDueNotifications } from '@/features/notifications/scheduler';
import {
  createMyWebhookDestination,
  deleteMyDestination,
  getMyCollectionNotifications,
  getMyNotificationSettings,
  rotateMySigningSecret,
  sendMyTestNotification,
  setMyDestinationPaused,
  setMyRoute,
  updateMyDestination,
} from '@/features/notifications/server';
import { createTestRateLimiter } from '@/features/notifications/test-rate-limit';
import { getMyOnboarding, setUpMyAccount } from '@/features/onboarding/server';
import { PLAN_LIMITS } from '@/features/plans/config';
import type { ImportSubscriptionItem } from '@/features/subscriptions/schema';
import { createMySubscription, importMySubscriptions, moveMySubscriptions } from '@/features/subscriptions/server';
import { db } from '@/lib/db';
import { aiUsageTable } from '@/lib/db/ai-usage-schema';
import { categoryTable } from '@/lib/db/category-schema';
import { collectionTable } from '@/lib/db/collection-schema';
import {
  notificationDestinationTable,
  notificationEventTable,
  notificationRouteTable,
  notificationSettingsTable,
} from '@/lib/db/notification-schema';
import { subscriptionTable } from '@/lib/db/subscription-schema';
import { UserFacingError } from '@/lib/errors';
import { seedAccount, seedUser } from '@/test/db';

const { lookup, request } = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));

vi.mock('node:dns/promises', () => ({ lookup }));
vi.mock('node:https', () => ({ request }));

let sentCount = 0;

beforeEach(() => {
  sentCount = 0;
  lookup.mockReset();
  lookup.mockResolvedValue([{ address: '93.184.215.14', family: 4 }]);
  request.mockReset();
  request.mockImplementation((_options: RequestOptions, onResponse: (response: EventEmitter) => void) =>
    Object.assign(new EventEmitter(), {
      end: () => {
        sentCount += 1;
        const response = Object.assign(new EventEmitter(), { statusCode: 204, headers: {}, destroy: () => {} });
        onResponse(response);
        response.emit('end');
      },
      destroy: () => {},
    }),
  );
});

async function openSpareConnections() {
  await Promise.all([1, 2, 3].map(() => db.execute(sql`select pg_sleep(0.01)`)));
}

function makeImportItem(name: string, category: string | null = null): ImportSubscriptionItem {
  return {
    name,
    iconRef: 'example.com',
    category,
    costAmount: 1000,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-12-01',
    status: 'active',
    deactivatedAt: null,
  };
}

async function seedRawSubscriptions(userId: string, collectionId: string, total: number, prefix = 'Sub') {
  if (total === 0) {
    return;
  }

  await db.insert(subscriptionTable).values(
    Array.from({ length: total }, (_, index) => ({
      userId,
      collectionId,
      name: `${prefix} ${index + 1}`,
      iconRef: 'example.com',
      costAmount: 1000,
      costFrequency: 'monthly' as const,
      nextInvoiceDate: '2026-12-01',
    })),
  );
}

it('enforces collection limits for Free, downgrade preservation, and concurrent Pro creates', async () => {
  const freeUser = await seedAccount();

  await expect(createMyCollection({ userId: freeUser.userId, name: 'Work', plan: 'free' })).rejects.toThrow(
    'The Free plan includes 1 collection. Upgrade to Pro for up to 25 collections.',
  );
  await expect(
    duplicateMyCollection({ userId: freeUser.userId, collectionId: freeUser.collectionId, plan: 'free' }),
  ).rejects.toThrow(UserFacingError);

  // A downgraded user with 2 collections keeps full read/edit/delete access,
  // but cannot create or duplicate while at or above the Free limit.
  const work = await createMyCollection({ userId: freeUser.userId, name: 'Work', plan: 'pro' });
  expect((await listMyCollections(freeUser.userId)).map((c) => c.name)).toEqual(['Personal', 'Work']);

  await renameMyCollection({ userId: freeUser.userId, collectionId: work.id, name: 'Client Work' });
  await expect(createMyCollection({ userId: freeUser.userId, name: 'Family', plan: 'free' })).rejects.toThrow(
    UserFacingError,
  );
  await deleteMyCollection({ userId: freeUser.userId, collectionId: work.id });
  expect((await listMyCollections(freeUser.userId)).map((c) => c.name)).toEqual(['Personal']);

  // Pro fair-use cap of 25 collections holds under concurrent creates.
  const proUser = await seedAccount();
  await db.insert(collectionTable).values(
    Array.from({ length: PLAN_LIMITS.pro.maxCollections - 2 }, (_, index) => ({
      userId: proUser.userId,
      name: `Extra ${index + 1}`,
    })),
  );

  await openSpareConnections();
  const results = await Promise.allSettled([
    createMyCollection({ userId: proUser.userId, name: 'Race A', plan: 'pro' }),
    createMyCollection({ userId: proUser.userId, name: 'Race B', plan: 'pro' }),
  ]);

  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  expect(await listMyCollections(proUser.userId)).toHaveLength(PLAN_LIMITS.pro.maxCollections);

  // Racing initial setup with createMyCollection on a brand-new Free user leaves only 1 collection.
  const brandNew = await seedUser();
  await openSpareConnections();
  await Promise.allSettled([
    setUpMyAccount({ userId: brandNew.id, timeZone: 'America/New_York' }),
    createMyCollection({ userId: brandNew.id, name: 'Work', plan: 'free' }),
  ]);
  expect(await listMyCollections(brandNew.id)).toHaveLength(1);
});

it('enforces per-collection and per-account subscription caps across create, import, move, and duplicate', async () => {
  const account = await seedAccount();
  const second = await createMyCollection({ userId: account.userId, name: 'Second', plan: 'pro' });
  const third = await createMyCollection({ userId: account.userId, name: 'Third', plan: 'pro' });

  // Fill Personal to 249 of 250.
  await seedRawSubscriptions(account.userId, account.collectionId, 249, 'Personal');

  // Importing 2 would exceed 250 in Personal; transaction rolls back completely.
  await expect(
    importMySubscriptions({
      userId: account.userId,
      collectionId: account.collectionId,
      items: [makeImportItem('Overflow 1'), makeImportItem('Overflow 2')],
      plan: 'pro',
    }),
  ).rejects.toThrow('A collection can hold up to 250 subscriptions.');

  // Two concurrent creates at 249 of 250 serialize: only one lands in Personal.
  await openSpareConnections();
  const concurrentCreates = await Promise.allSettled([
    createMySubscription({
      userId: account.userId,
      collectionId: account.collectionId,
      name: 'Sub 250 A',
      iconRef: 'example.com',
      costAmount: 1000,
      costFrequency: 'monthly',
      nextInvoiceDate: '2026-12-01',
      plan: 'pro',
    }),
    createMySubscription({
      userId: account.userId,
      collectionId: account.collectionId,
      name: 'Sub 250 B',
      iconRef: 'example.com',
      costAmount: 1000,
      costFrequency: 'monthly',
      nextInvoiceDate: '2026-12-01',
      plan: 'pro',
    }),
  ]);
  expect(concurrentCreates.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(concurrentCreates.filter((r) => r.status === 'rejected')).toHaveLength(1);

  // Moving a subscription into a full collection is also rejected.
  const movable = await createMySubscription({
    userId: account.userId,
    collectionId: second.id,
    name: 'Movable',
    iconRef: 'example.com',
    costAmount: 1000,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-12-01',
    plan: 'pro',
  });
  await expect(
    moveMySubscriptions({
      userId: account.userId,
      subscriptionIds: [movable.id],
      collectionId: account.collectionId,
      plan: 'pro',
    }),
  ).rejects.toThrow('A collection can hold up to 250 subscriptions.');

  // Fill Second to 250 (account total is now 500 = 250 + 250).
  await seedRawSubscriptions(account.userId, second.id, 249, 'Second');

  // Third collection is empty, but adding 1 more exceeds the 500/account guardrail.
  await expect(
    createMySubscription({
      userId: account.userId,
      collectionId: third.id,
      name: 'Account 501',
      iconRef: 'example.com',
      costAmount: 1000,
      costFrequency: 'monthly',
      nextInvoiceDate: '2026-12-01',
      plan: 'pro',
    }),
  ).rejects.toThrow('You can track up to 500 subscriptions per account.');

  // Duplicating a populated collection also fails when it would exceed 500/account.
  await expect(
    duplicateMyCollection({ userId: account.userId, collectionId: account.collectionId, plan: 'pro' }),
  ).rejects.toThrow('You can track up to 500 subscriptions per account.');

  const [{ total }] = await db
    .select({ total: count() })
    .from(subscriptionTable)
    .where(eq(subscriptionTable.userId, account.userId));
  expect(total).toBe(500);
});

it('enforces the 50-category per-collection cap while keeping idempotent lookups working', async () => {
  const account = await seedAccount();
  // Account starts with 7 starter categories; add 43 to hit 50.
  await db.insert(categoryTable).values(
    Array.from({ length: 43 }, (_, index) => ({
      userId: account.userId,
      collectionId: account.collectionId,
      name: `Custom ${index + 1}`,
    })),
  );

  // Existing category lookup succeeds even at the cap.
  const existing = await createMyCategory({
    userId: account.userId,
    collectionId: account.collectionId,
    name: 'entertainment',
    plan: 'free',
  });
  expect(existing.name).toBe('Entertainment');

  // Creating a 51st category fails.
  await expect(
    createMyCategory({
      userId: account.userId,
      collectionId: account.collectionId,
      name: 'Category 51',
      plan: 'free',
    }),
  ).rejects.toThrow('A collection can have up to 50 categories.');

  // Importing a row with a brand-new 51st category fails atomically without saving the subscription.
  await expect(
    importMySubscriptions({
      userId: account.userId,
      collectionId: account.collectionId,
      items: [makeImportItem('New Sub', 'Brand New Category')],
      plan: 'free',
    }),
  ).rejects.toThrow('A collection can have up to 50 categories.');

  const [{ subs }] = await db
    .select({ subs: count() })
    .from(subscriptionTable)
    .where(eq(subscriptionTable.collectionId, account.collectionId));
  expect(subs).toBe(0);
});

it('gates notifications behind Pro, preserves saved config on downgrade, and stops jobs from sending on Free', async () => {
  const account = await seedAccount();

  // Free user cannot create destinations or see the reminder onboarding invitation.
  await expect(
    createMyWebhookDestination({
      userId: account.userId,
      type: 'webhook',
      name: 'Hooks',
      url: 'https://hooks.example.com/everysub',
      plan: 'free',
    }),
  ).rejects.toThrow('Notifications are included with Pro.');

  await createMySubscription({
    userId: account.userId,
    collectionId: account.collectionId,
    name: 'Netflix',
    iconRef: 'netflix.com',
    costAmount: 1599,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-03-10',
    plan: 'free',
  });
  expect(await getMyOnboarding(account.userId, 'free')).toEqual({ completed: true, reminderInvitation: null });
  // Invitation was left pending, so upgrading to Pro still offers it.
  expect(await getMyOnboarding(account.userId, 'pro')).toEqual({
    completed: true,
    reminderInvitation: { collection: { id: account.collectionId, name: 'Personal' } },
  });

  // Set up destination and route while on Pro.
  const { destinationId } = await createMyWebhookDestination({
    userId: account.userId,
    type: 'webhook',
    name: 'Hooks',
    url: 'https://hooks.example.com/everysub',
    plan: 'pro',
  });
  await setMyRoute({
    userId: account.userId,
    collectionId: account.collectionId,
    destinationId,
    kind: 'renewal_reminder',
    enabled: true,
    reviewedInclusion: [],
    plan: 'pro',
  });

  // Backdate setup so March 7 reminder is eligible for March 10 renewal.
  const setUpAt = new Date('2026-01-01T00:00:00Z');
  await db
    .update(notificationSettingsTable)
    .set({ timingChangedAt: setUpAt })
    .where(eq(notificationSettingsTable.userId, account.userId));
  await db
    .update(notificationRouteTable)
    .set({ createdAt: setUpAt })
    .where(eq(notificationRouteTable.userId, account.userId));
  await db
    .update(subscriptionTable)
    .set({ remindersEligibleAt: setUpAt })
    .where(eq(subscriptionTable.userId, account.userId));

  // After downgrading to Free: reads preserve config, mutations are blocked, cleanup stays allowed.
  const settingsOnFree = await getMyNotificationSettings(account.userId, 'free');
  expect(settingsOnFree.notificationsEnabled).toBe(false);
  expect(settingsOnFree.destinations).toHaveLength(1);

  const collectionNotifsOnFree = await getMyCollectionNotifications(account.userId, account.collectionId, 'free');
  expect(collectionNotifsOnFree.notificationsEnabled).toBe(false);
  expect(collectionNotifsOnFree.destinations[0]?.collectionRoutes.renewal_reminder).toBe(true);

  await expect(
    updateMyDestination({ userId: account.userId, destinationId, name: 'Renamed', plan: 'free' }),
  ).rejects.toThrow('Notifications are included with Pro.');
  await expect(rotateMySigningSecret({ userId: account.userId, destinationId, plan: 'free' })).rejects.toThrow(
    'Notifications are included with Pro.',
  );
  await expect(
    sendMyTestNotification({ userId: account.userId, destinationId, kind: 'renewal_reminder', plan: 'free' }),
  ).rejects.toThrow('Notifications are included with Pro.');
  await setMyDestinationPaused({ userId: account.userId, destinationId, paused: true, plan: 'free' });
  await expect(
    setMyDestinationPaused({ userId: account.userId, destinationId, paused: false, plan: 'free' }),
  ).rejects.toThrow('Notifications are included with Pro.');
  await setMyDestinationPaused({ userId: account.userId, destinationId, paused: false, plan: 'pro' });

  // Scheduler skips Free accounts.
  const reminderTime = new Date('2026-03-07T14:00:00Z');
  const skippedSchedule = await scheduleDueNotifications({
    now: reminderTime,
    getPlans: async () => new Map([[account.userId, 'free']]),
  });
  expect(skippedSchedule.created).toBe(0);

  // If an event was scheduled while on Pro and the user downgraded before delivery, delivery cancels it.
  const scheduledOnPro = await scheduleDueNotifications({
    now: reminderTime,
    getPlans: async () => new Map([[account.userId, 'pro']]),
  });
  expect(scheduledOnPro.created).toBe(1);

  const deliveryOnFree = await deliverDueNotifications({
    clock: () => reminderTime,
    getPlan: async () => 'free',
  });
  expect(deliveryOnFree).toMatchObject({ attempted: 1, cancelled: 1, succeeded: 0 });
  expect(sentCount).toBe(0);

  const [event] = await db
    .select()
    .from(notificationEventTable)
    .where(eq(notificationEventTable.userId, account.userId));
  expect(event.status).toBe('cancelled');

  // Downgraded user can still turn off routes and delete destinations.
  await setMyRoute({
    userId: account.userId,
    collectionId: account.collectionId,
    destinationId,
    kind: 'renewal_reminder',
    enabled: false,
    plan: 'free',
  });
  await deleteMyDestination({ userId: account.userId, destinationId });
  expect(await db.select().from(notificationDestinationTable)).toHaveLength(0);
});

it('enforces the Pro 10 webhook/Discord destination cap and hourly test notification limit', async () => {
  const account = await seedAccount();

  // Seed 9 webhook destinations, then race 2 concurrent creates — only the 10th succeeds.
  await db.insert(notificationDestinationTable).values(
    Array.from({ length: 9 }, (_, index) => ({
      userId: account.userId,
      type: 'discord' as const,
      name: `Discord ${index + 1}`,
      webhookUrl: `https://discord.com/api/webhooks/${index + 1}/token`,
    })),
  );

  await openSpareConnections();
  const raceResults = await Promise.allSettled([
    createMyWebhookDestination({
      userId: account.userId,
      type: 'webhook',
      name: 'Hook A',
      url: 'https://a.example.com/hook',
      plan: 'pro',
    }),
    createMyWebhookDestination({
      userId: account.userId,
      type: 'webhook',
      name: 'Hook B',
      url: 'https://b.example.com/hook',
      plan: 'pro',
    }),
  ]);
  expect(raceResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(raceResults.filter((r) => r.status === 'rejected')).toHaveLength(1);

  const [{ destCount }] = await db
    .select({ destCount: count() })
    .from(notificationDestinationTable)
    .where(
      and(eq(notificationDestinationTable.userId, account.userId), eq(notificationDestinationTable.type, 'webhook')),
    );
  expect(destCount).toBe(1);

  // Test notification hourly cap (15/hr): 15 succeed across time, 16th fails, cooldown rejection doesn't burn a slot.
  const [destination] = await db
    .select({ id: notificationDestinationTable.id })
    .from(notificationDestinationTable)
    .where(eq(notificationDestinationTable.userId, account.userId))
    .limit(1);
  const limiter = createTestRateLimiter();
  const baseTime = new Date('2026-04-01T12:00:00Z');

  for (let i = 0; i < PLAN_LIMITS.pro.maxTestNotificationsPerHour; i += 1) {
    const result = await sendMyTestNotification({
      userId: account.userId,
      destinationId: destination.id,
      kind: 'renewal_reminder',
      plan: 'pro',
      now: new Date(baseTime.getTime() + i * 30_000),
      rateLimiter: limiter,
    });
    expect(result.ok).toBe(true);

    // Immediate retry within 10s hits per-destination cooldown without burning an hourly slot.
    if (i === 0) {
      await expect(
        sendMyTestNotification({
          userId: account.userId,
          destinationId: destination.id,
          kind: 'renewal_reminder',
          plan: 'pro',
          now: new Date(baseTime.getTime() + 1_000),
          rateLimiter: limiter,
        }),
      ).rejects.toThrow('Wait a few seconds before sending another test');
    }
  }

  await expect(
    sendMyTestNotification({
      userId: account.userId,
      destinationId: destination.id,
      kind: 'renewal_reminder',
      plan: 'pro',
      now: new Date(baseTime.getTime() + 20 * 60_000),
      rateLimiter: limiter,
    }),
  ).rejects.toThrow('You’ve reached the hourly limit of 15 test notifications. Try again later.');
});

it('evaluates Free lifetime and Pro monthly smart import quotas from ai_usage rows', async () => {
  const account = await seedAccount();
  const now = new Date('2026-10-01T12:00:00Z');
  const day = 24 * 60 * 60 * 1000;
  const meta = { modelId: 'gpt-6-sol', fileCount: 1, pageCount: 1 };

  // Seed 2 successes: one 60 days ago and one 5 days ago.
  await db.insert(aiUsageTable).values([
    {
      userId: account.userId,
      feature: 'smart_import',
      status: 'succeeded',
      createdAt: new Date(now.getTime() - 60 * day),
      metadata: meta,
    },
    {
      userId: account.userId,
      feature: 'smart_import',
      status: 'succeeded',
      createdAt: new Date(now.getTime() - 5 * day),
      metadata: meta,
    },
  ]);

  const freeUsage = await getMySmartImportUsage(account.userId, { plan: 'free', now });
  expect(freeUsage).toEqual({ status: 'lifetime_limit', limit: 2 });

  const proUsage = await getMySmartImportUsage(account.userId, { plan: 'pro', now });
  // Only 1 run is in the last 30 days, so Pro still has its full daily window of 5.
  expect(proUsage).toEqual({ status: 'available', successesRemaining: 5, window: 'day' });

  // Concurrent run reservations on a Free user with 1 starter run left: only 1 can start.
  const freeStarter = await seedAccount();
  await db.insert(aiUsageTable).values({
    userId: freeStarter.userId,
    feature: 'smart_import',
    status: 'succeeded',
    createdAt: new Date(Date.now() - 40 * day),
    metadata: meta,
  });

  await openSpareConnections();
  const reservations = await Promise.allSettled([
    startSmartImportRun(freeStarter.userId, meta, PLAN_LIMITS.free.smartImport),
    startSmartImportRun(freeStarter.userId, meta, PLAN_LIMITS.free.smartImport),
  ]);
  expect(reservations.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(reservations.filter((r) => r.status === 'rejected')).toHaveLength(1);
});
