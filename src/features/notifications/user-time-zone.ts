import { eq } from 'drizzle-orm';

import { FALLBACK_TIME_ZONE, normalizeTimeZone, toLocalDateKey } from '@/features/notifications/time';
import { db, type DbExecutor } from '@/lib/db';
import { notificationSettingsTable } from '@/lib/db/notification-schema';

export async function getUserTimeZone(userId: string, executor: DbExecutor = db): Promise<string> {
  const [settings] = await executor
    .select({ timeZone: notificationSettingsTable.timeZone })
    .from(notificationSettingsTable)
    .where(eq(notificationSettingsTable.userId, userId))
    .limit(1);

  return settings?.timeZone ?? FALLBACK_TIME_ZONE;
}

export async function getUserLocalDate(
  userId: string,
  now: Date = new Date(),
  executor: DbExecutor = db,
): Promise<string> {
  return toLocalDateKey(now, await getUserTimeZone(userId, executor));
}

export async function saveInitialTimeZone(
  userId: string,
  timeZone: string | undefined,
  executor: DbExecutor = db,
): Promise<void> {
  const normalized = timeZone ? normalizeTimeZone(timeZone) : null;

  if (!normalized) {
    return;
  }

  await executor.insert(notificationSettingsTable).values({ userId, timeZone: normalized }).onConflictDoNothing();
}
