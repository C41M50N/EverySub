import { setUpMyAccount } from '@/features/onboarding/server';
import { generateId } from '@/lib/data-utils';
import { db } from '@/lib/db';
import { user } from '@/lib/db/auth-schema';

export async function seedUser() {
  const id = generateId();
  const [row] = await db
    .insert(user)
    .values({ id, name: `User ${id.slice(0, 6)}`, email: `${id}@example.com`, emailVerified: true })
    .returning();

  return row;
}

export async function seedAccount(overrides: { timeZone?: string } = {}) {
  const account = await seedUser();
  const { collectionId } = await setUpMyAccount({
    userId: account.id,
    timeZone: overrides.timeZone ?? 'America/New_York',
  });

  return { userId: account.id, collectionId };
}
