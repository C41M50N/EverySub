import { PolarClientError } from '@polar-sh/sdk';
import type { models, webhooks } from '@polar-sh/sdk/2027-01';
import { and, count, eq, gt, inArray, sql } from 'drizzle-orm';

import {
  getBillingSettingsUrl,
  getPolarAvailability,
  getPolarClient,
  type PolarProductKey,
} from '@/features/billing/polar';
import { deriveBillingSnapshot } from '@/features/billing/state';
import { MONTHLY_USAGE_WINDOW_MS } from '@/features/imports/usage';
import { getPlanLimits, type PlanLimits, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db, type DbExecutor } from '@/lib/db';
import { aiUsageTable } from '@/lib/db/ai-usage-schema';
import { user } from '@/lib/db/auth-schema';
import { billingAccountTable, polarWebhookEventTable, type BillingInterval } from '@/lib/db/billing-schema';
import { collectionTable } from '@/lib/db/collection-schema';
import { notificationDestinationTable } from '@/lib/db/notification-schema';
import { subscriptionTable } from '@/lib/db/subscription-schema';
import { UserFacingError } from '@/lib/errors';

export type BillingUsage = {
  collections: number;
  subscriptions: number;
  webhookDestinations: number;
  smartImportsUsed: number;
  smartImportsWindow: 'lifetime' | 'month';
};

export type BillingSubscriptionSummary = {
  status: string | null;
  interval: BillingInterval | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
};

export type BillingSummary = {
  plan: PlanTier;
  limits: PlanLimits;
  usage: BillingUsage;
  polarConfigured: boolean;
  polarEnvironment: 'sandbox' | 'production' | null;
  unavailableReason: string | null;
  subscription: BillingSubscriptionSummary | null;
  hasPortal: boolean;
};

export const POLAR_MIN_WEBHOOK_API_VERSION = '2027-01';

export type PolarWebhookOutcome = 'processed' | 'duplicate' | 'ignored' | 'unsupported_version';

function isSupportedPolarWebhookVersion(version: string): boolean {
  return /^\d{4}-\d{2}$/.test(version) && version >= POLAR_MIN_WEBHOOK_API_VERSION;
}

async function resolveUserIdForCustomerState(
  state: models.CustomerState,
  executor: DbExecutor,
): Promise<string | null> {
  if (state.external_id) {
    const [existingUser] = await executor
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, state.external_id))
      .limit(1);

    if (existingUser) {
      return existingUser.id;
    }
  }

  const [existingAccount] = await executor
    .select({ userId: billingAccountTable.userId })
    .from(billingAccountTable)
    .where(eq(billingAccountTable.polarCustomerId, state.id))
    .limit(1);

  return existingAccount?.userId ?? null;
}

async function applyCustomerState(
  input: { state: models.CustomerState; eventTimestamp?: string | null; now?: Date },
  executor: DbExecutor = db,
): Promise<{ applied: boolean; userId: string | null }> {
  const userId = await resolveUserIdForCustomerState(input.state, executor);

  if (!userId) {
    return { applied: false, userId: null };
  }

  const snapshot = deriveBillingSnapshot(input.state);
  const now = input.now ?? new Date();
  const webhookTimestamp = input.eventTimestamp ?? null;

  const run = async (tx: DbExecutor) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${userId}`}))`);

    if (webhookTimestamp !== null) {
      // Pass Polar's raw ISO timestamp to Postgres so microsecond precision is preserved.
      const timestampExpr = sql`${webhookTimestamp}::timestamptz`;

      const updated = await tx
        .insert(billingAccountTable)
        .values({
          userId,
          polarCustomerId: snapshot.polarCustomerId,
          plan: snapshot.plan,
          subscriptionId: snapshot.subscriptionId,
          subscriptionStatus: snapshot.subscriptionStatus,
          billingInterval: snapshot.billingInterval,
          currentPeriodEnd: snapshot.currentPeriodEnd,
          cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
          lastEventTimestamp: timestampExpr,
          syncedAt: now,
        })
        .onConflictDoUpdate({
          target: billingAccountTable.userId,
          set: {
            polarCustomerId: snapshot.polarCustomerId,
            plan: snapshot.plan,
            subscriptionId: snapshot.subscriptionId,
            subscriptionStatus: snapshot.subscriptionStatus,
            billingInterval: snapshot.billingInterval,
            currentPeriodEnd: snapshot.currentPeriodEnd,
            cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
            lastEventTimestamp: timestampExpr,
            syncedAt: now,
          },
          setWhere: sql`${billingAccountTable.lastEventTimestamp} is null or ${billingAccountTable.lastEventTimestamp} < ${timestampExpr}`,
        })
        .returning({ userId: billingAccountTable.userId });

      return updated.length > 0;
    }

    // Live API refreshes update synced state without advancing the Polar webhook watermark,
    // so clock skew between this server and Polar can never suppress a future webhook.
    const updated = await tx
      .insert(billingAccountTable)
      .values({
        userId,
        polarCustomerId: snapshot.polarCustomerId,
        plan: snapshot.plan,
        subscriptionId: snapshot.subscriptionId,
        subscriptionStatus: snapshot.subscriptionStatus,
        billingInterval: snapshot.billingInterval,
        currentPeriodEnd: snapshot.currentPeriodEnd,
        cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
        syncedAt: now,
      })
      .onConflictDoUpdate({
        target: billingAccountTable.userId,
        set: {
          polarCustomerId: snapshot.polarCustomerId,
          plan: snapshot.plan,
          subscriptionId: snapshot.subscriptionId,
          subscriptionStatus: snapshot.subscriptionStatus,
          billingInterval: snapshot.billingInterval,
          currentPeriodEnd: snapshot.currentPeriodEnd,
          cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
          syncedAt: now,
        },
      })
      .returning({ userId: billingAccountTable.userId });

    return updated.length > 0;
  };

  const applied = executor === db ? await db.transaction(run) : await run(executor);

  return { applied, userId };
}

export async function handlePolarWebhookEvent(
  webhookId: string,
  event: webhooks.WebhookPayload,
): Promise<PolarWebhookOutcome> {
  if (!isSupportedPolarWebhookVersion(event.api_version)) {
    return 'unsupported_version';
  }

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(polarWebhookEventTable)
      .values({ id: webhookId, type: event.type })
      .onConflictDoNothing()
      .returning({ id: polarWebhookEventTable.id });

    if (inserted.length === 0) {
      return 'duplicate';
    }

    if (event.type !== 'customer.state_changed') {
      return 'ignored';
    }

    const eventTimestamp = Number.isNaN(Date.parse(event.timestamp)) ? null : event.timestamp;

    await applyCustomerState({ state: event.data, eventTimestamp }, tx);

    return 'processed';
  });
}

export async function getMyBillingSummary(
  userId: string,
  planOverride?: PlanTier,
  now: Date = new Date(),
): Promise<BillingSummary> {
  const availability = getPolarAvailability();
  const plan = planOverride ?? (await getUserPlan(userId));
  const limits = getPlanLimits(plan);
  const smartImportsWindow: BillingUsage['smartImportsWindow'] =
    limits.smartImport.lifetimeSuccesses !== null ? 'lifetime' : 'month';

  const smartImportWhere =
    smartImportsWindow === 'lifetime'
      ? and(
          eq(aiUsageTable.userId, userId),
          eq(aiUsageTable.feature, 'smart_import'),
          eq(aiUsageTable.status, 'succeeded'),
        )
      : and(
          eq(aiUsageTable.userId, userId),
          eq(aiUsageTable.feature, 'smart_import'),
          eq(aiUsageTable.status, 'succeeded'),
          gt(aiUsageTable.createdAt, new Date(now.getTime() - MONTHLY_USAGE_WINDOW_MS)),
        );

  const [[account], [collectionCount], [subscriptionCount], [webhookDestinationCount], [smartImportCount]] =
    await Promise.all([
      db.select().from(billingAccountTable).where(eq(billingAccountTable.userId, userId)).limit(1),
      db.select({ total: count() }).from(collectionTable).where(eq(collectionTable.userId, userId)),
      db.select({ total: count() }).from(subscriptionTable).where(eq(subscriptionTable.userId, userId)),
      db
        .select({ total: count() })
        .from(notificationDestinationTable)
        .where(
          and(
            eq(notificationDestinationTable.userId, userId),
            inArray(notificationDestinationTable.type, ['webhook', 'discord']),
          ),
        ),
      db.select({ total: count() }).from(aiUsageTable).where(smartImportWhere),
    ]);

  const subscription: BillingSubscriptionSummary | null =
    account && (account.subscriptionId || account.subscriptionStatus)
      ? {
          status: account.subscriptionStatus,
          interval: account.billingInterval,
          currentPeriodEnd: account.currentPeriodEnd,
          cancelAtPeriodEnd: account.cancelAtPeriodEnd,
        }
      : null;

  return {
    plan,
    limits,
    usage: {
      collections: collectionCount?.total ?? 0,
      subscriptions: subscriptionCount?.total ?? 0,
      webhookDestinations: webhookDestinationCount?.total ?? 0,
      smartImportsUsed: smartImportCount?.total ?? 0,
      smartImportsWindow,
    },
    polarConfigured: availability.available,
    polarEnvironment: availability.available ? availability.environment : null,
    unavailableReason: availability.available ? null : availability.message,
    subscription,
    hasPortal: availability.available && Boolean(account?.polarCustomerId),
  };
}

export type PolarClient = ReturnType<typeof getPolarClient>;

export async function createMyCheckoutSession(input: {
  userId: string;
  product: PolarProductKey;
  polarClient?: PolarClient;
}): Promise<{ url: string }> {
  let polar = input.polarClient;

  if (!polar) {
    const availability = getPolarAvailability();

    if (!availability.available) {
      throw new UserFacingError(availability.message);
    }

    polar = getPolarClient();
  }

  const [[account], [billing]] = await Promise.all([
    db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, input.userId)).limit(1),
    db
      .select({ plan: billingAccountTable.plan, subscriptionId: billingAccountTable.subscriptionId })
      .from(billingAccountTable)
      .where(eq(billingAccountTable.userId, input.userId))
      .limit(1),
  ]);

  if (!account) {
    throw new Error('User not found');
  }

  if (billing?.plan === 'pro' && billing.subscriptionId) {
    throw new UserFacingError('You already have an active Pro subscription. Switch plans in the billing portal.');
  }

  const externalProducts: PolarProductKey[] =
    input.product === 'pro_annual' ? ['pro_annual', 'pro_monthly'] : ['pro_monthly', 'pro_annual'];

  const checkout = await polar.checkouts.create({
    external_products: externalProducts,
    external_customer_id: input.userId,
    customer_email: account.email,
    customer_name: account.name,
    success_url: getBillingSettingsUrl({ checkout: 'success' }),
    return_url: getBillingSettingsUrl(),
  });

  return { url: checkout.url };
}

export async function createMyPortalSession(input: {
  userId: string;
  polarClient?: PolarClient;
}): Promise<{ url: string }> {
  let polar = input.polarClient;

  if (!polar) {
    const availability = getPolarAvailability();

    if (!availability.available) {
      throw new UserFacingError(availability.message);
    }

    polar = getPolarClient();
  }

  const [billing] = await db
    .select({ polarCustomerId: billingAccountTable.polarCustomerId })
    .from(billingAccountTable)
    .where(eq(billingAccountTable.userId, input.userId))
    .limit(1);

  const portalReturnUrl = getBillingSettingsUrl({ portal: 'return' });

  try {
    const session = await polar.customerSessions.create(
      billing?.polarCustomerId
        ? { customer_id: billing.polarCustomerId, return_url: portalReturnUrl }
        : { external_customer_id: input.userId, return_url: portalReturnUrl },
    );

    return { url: session.customer_portal_url };
  } catch (error) {
    if (error instanceof PolarClientError && error.statusCode === 404) {
      throw new UserFacingError('No billing account found yet.');
    }

    throw error;
  }
}

export async function syncMyBillingState(
  userId: string,
  options: { polarClient?: PolarClient; now?: Date } = {},
): Promise<BillingSummary> {
  let polar = options.polarClient;
  const now = options.now ?? new Date();

  if (!polar) {
    if (!getPolarAvailability().available) {
      return getMyBillingSummary(userId, undefined, now);
    }

    polar = getPolarClient();
  }

  try {
    const state = await polar.customers.getStateExternal(userId);
    await applyCustomerState({ state, now });
  } catch (error) {
    if (!(error instanceof PolarClientError && error.statusCode === 404)) {
      throw error;
    }
  }

  return getMyBillingSummary(userId, undefined, now);
}
