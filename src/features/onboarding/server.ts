import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import { INITIAL_COLLECTION_NAME } from '@/features/collections/schema';
import { getMyCollection, insertCollection } from '@/features/collections/server';
import { getReminderDestinations } from '@/features/notifications/reminder-setup';
import { getMyCollectionNotifications } from '@/features/notifications/server';
import { saveInitialTimeZone } from '@/features/notifications/user-time-zone';
import { getPlanLimits, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db, type DbExecutor, type DbTransaction } from '@/lib/db';
import { collectionTable } from '@/lib/db/collection-schema';
import { onboardingTable } from '@/lib/db/onboarding-schema';
import { subscriptionTable } from '@/lib/db/subscription-schema';

export type ReminderInvitation = {
  collection: { id: string; name: string } | null;
};

export type OnboardingStatus = {
  completed: boolean;
  reminderInvitation: ReminderInvitation | null;
};

async function getOrCreateOnboarding(executor: DbExecutor, userId: string) {
  const findOnboarding = () =>
    executor.select().from(onboardingTable).where(eq(onboardingTable.userId, userId)).limit(1);

  const [existing] = await findOnboarding();

  if (existing) {
    return existing;
  }

  // Legacy accounts predating the onboarding table already have subscriptions, so backfill them as complete with no reminder invitation.
  const [subscription] = await executor
    .select({ id: subscriptionTable.id })
    .from(subscriptionTable)
    .where(eq(subscriptionTable.userId, userId))
    .limit(1);

  await executor
    .insert(onboardingTable)
    .values(
      subscription ? { userId, firstSubscriptionSavedAt: new Date(), reminderInvitation: 'suppressed' } : { userId },
    )
    .onConflictDoNothing();

  const [created] = await findOnboarding();

  return created;
}

export async function setUpMyAccount(input: { userId: string; timeZone?: string }) {
  return db.transaction(async (tx) => {
    await getOrCreateOnboarding(tx, input.userId);

    // Serializes setup per account, so overlapping visits can't each see no
    // collections and create two.
    await tx
      .select({ userId: onboardingTable.userId })
      .from(onboardingTable)
      .where(eq(onboardingTable.userId, input.userId))
      .for('update');

    // Serializes setup with collection creation so a Free account can't race
    // first-visit setup and createMyCollection to end up with two collections.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`collections:${input.userId}`}))`);

    // Matches the order collections are listed in, so this is the one
    // /dashboard opens.
    const [first] = await tx
      .select({ id: collectionTable.id })
      .from(collectionTable)
      .where(eq(collectionTable.userId, input.userId))
      .orderBy(asc(collectionTable.name))
      .limit(1);

    if (first) {
      return { collectionId: first.id };
    }

    const collection = await insertCollection(tx, { userId: input.userId, name: INITIAL_COLLECTION_NAME });
    await saveInitialTimeZone(input.userId, input.timeZone, tx);

    return { collectionId: collection.id };
  });
}

export async function getMyOnboarding(userId: string, plan?: PlanTier): Promise<OnboardingStatus> {
  const [onboarding, resolvedPlan] = await Promise.all([
    getOrCreateOnboarding(db, userId),
    plan ? Promise.resolve(plan) : getUserPlan(userId),
  ]);
  const completed = onboarding.firstSubscriptionSavedAt !== null;

  if (onboarding.reminderInvitation !== 'pending' || !getPlanLimits(resolvedPlan).notificationsEnabled) {
    return { completed, reminderInvitation: null };
  }

  const collection = onboarding.collectionId ? await getMyCollection(userId, onboarding.collectionId) : null;

  if (
    collection &&
    getReminderDestinations(await getMyCollectionNotifications(userId, collection.id, resolvedPlan)).length > 0
  ) {
    await db
      .update(onboardingTable)
      .set({ reminderInvitation: 'suppressed' })
      .where(and(eq(onboardingTable.userId, userId), eq(onboardingTable.reminderInvitation, 'pending')));

    return { completed, reminderInvitation: null };
  }

  return {
    completed,
    reminderInvitation: { collection: collection ? { id: collection.id, name: collection.name } : null },
  };
}

export async function markMyReminderInvitationShown(userId: string) {
  await db
    .update(onboardingTable)
    .set({ reminderInvitation: 'shown' })
    .where(and(eq(onboardingTable.userId, userId), eq(onboardingTable.reminderInvitation, 'pending')));
}

/** Call before inserting subscription rows in `tx`, or `getOrCreateOnboarding` will treat the new rows as legacy subscriptions and suppress the invitation. */
export async function recordSubscriptionSave(tx: DbTransaction, input: { userId: string; collectionId: string }) {
  const onboarding = await getOrCreateOnboarding(tx, input.userId);

  if (onboarding.firstSubscriptionSavedAt) {
    return;
  }

  // The null check makes a concurrent first save a no-op once this commits.
  await tx
    .update(onboardingTable)
    .set({ firstSubscriptionSavedAt: new Date(), collectionId: input.collectionId, reminderInvitation: 'pending' })
    .where(and(eq(onboardingTable.userId, input.userId), isNull(onboardingTable.firstSubscriptionSavedAt)));
}
