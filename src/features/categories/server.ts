import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';

import { dedupeCategoryNames, toCategoryNameKey } from '@/features/categories/names';
import { getMyCollection } from '@/features/collections/server';
import { getCategoryLimitMessage, getPlanLimits, PLAN_LIMITS, type PlanTier } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db, type DbExecutor, type DbTransaction } from '@/lib/db';
import { CATEGORY_NAME_UNIQUE_CONSTRAINT, categoryTable } from '@/lib/db/category-schema';
import { isUniqueViolation } from '@/lib/db/errors';
import { UserFacingError } from '@/lib/errors';

export type Category = typeof categoryTable.$inferSelect;

async function assertCollectionOwnership(userId: string, collectionId: string) {
  const collection = await getMyCollection(userId, collectionId);

  if (!collection) {
    throw new Error('Collection not found');
  }
}

export async function listMyCategories(userId: string, collectionId: string) {
  return db
    .select()
    .from(categoryTable)
    .where(and(eq(categoryTable.userId, userId), eq(categoryTable.collectionId, collectionId)))
    .orderBy(asc(categoryTable.name));
}

/** Idempotent by `lower(name)`: returns the existing category instead of failing on duplicates. */
export async function createMyCategory(input: { userId: string; collectionId: string; name: string; plan?: PlanTier }) {
  await assertCollectionOwnership(input.userId, input.collectionId);

  const plan = input.plan ?? (await getUserPlan(input.userId));
  const { maxCategoriesPerCollection } = getPlanLimits(plan);
  const nameKey = toCategoryNameKey(input.name);

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`categories:${input.collectionId}`}))`);

    const findExisting = () =>
      tx
        .select()
        .from(categoryTable)
        .where(
          and(
            eq(categoryTable.userId, input.userId),
            eq(categoryTable.collectionId, input.collectionId),
            sql`lower(${categoryTable.name}) = ${nameKey}`,
          ),
        )
        .limit(1);

    const [existing] = await findExisting();

    if (existing) {
      return existing;
    }

    const [{ existingCount }] = await tx
      .select({ existingCount: count() })
      .from(categoryTable)
      .where(and(eq(categoryTable.userId, input.userId), eq(categoryTable.collectionId, input.collectionId)));

    if (existingCount >= maxCategoriesPerCollection) {
      throw new UserFacingError(getCategoryLimitMessage(maxCategoriesPerCollection));
    }

    try {
      const [category] = await tx
        .insert(categoryTable)
        .values({
          userId: input.userId,
          collectionId: input.collectionId,
          name: input.name,
        })
        .returning();

      return category;
    } catch (error) {
      if (isUniqueViolation(error, CATEGORY_NAME_UNIQUE_CONSTRAINT)) {
        const [existingAfterRace] = await findExisting();

        if (existingAfterRace) {
          return existingAfterRace;
        }
      }

      throw error;
    }
  });
}

/** `categoryIdByKey` is keyed by `toCategoryNameKey(name)`. */
export async function findOrCreateCategoriesByName(
  tx: DbTransaction,
  input: { userId: string; collectionId: string; names: Iterable<string>; maxCategories?: number },
) {
  const names = dedupeCategoryNames(input.names);
  const categoryIdByKey = new Map<string, string>();
  let createdCount = 0;

  if (names.length === 0) {
    return { categoryIdByKey, createdCount };
  }

  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`categories:${input.collectionId}`}))`);

  const selectByKeys = (keys: string[]) =>
    tx
      .select({ id: categoryTable.id, name: categoryTable.name })
      .from(categoryTable)
      .where(
        and(
          eq(categoryTable.userId, input.userId),
          eq(categoryTable.collectionId, input.collectionId),
          inArray(sql`lower(${categoryTable.name})`, keys),
        ),
      );
  const addToMapping = (categories: { id: string; name: string }[]) => {
    for (const category of categories) {
      categoryIdByKey.set(toCategoryNameKey(category.name), category.id);
    }
  };
  const getMissingNames = () => names.filter((name) => !categoryIdByKey.has(toCategoryNameKey(name)));

  addToMapping(await selectByKeys(names.map(toCategoryNameKey)));

  const namesToCreate = getMissingNames();

  if (namesToCreate.length > 0) {
    const maxCategories = input.maxCategories ?? PLAN_LIMITS.pro.maxCategoriesPerCollection;
    const [{ existingCount }] = await tx
      .select({ existingCount: count() })
      .from(categoryTable)
      .where(and(eq(categoryTable.userId, input.userId), eq(categoryTable.collectionId, input.collectionId)));

    if (existingCount + namesToCreate.length > maxCategories) {
      throw new UserFacingError(getCategoryLimitMessage(maxCategories));
    }

    const created = await tx
      .insert(categoryTable)
      .values(namesToCreate.map((name) => ({ userId: input.userId, collectionId: input.collectionId, name })))
      .onConflictDoNothing()
      .returning({ id: categoryTable.id, name: categoryTable.name });

    addToMapping(created);
    createdCount = created.length;

    const racedNames = getMissingNames();

    if (racedNames.length > 0) {
      addToMapping(await selectByKeys(racedNames.map(toCategoryNameKey)));
    }

    if (getMissingNames().length > 0) {
      throw new Error('Failed to resolve categories');
    }
  }

  return { categoryIdByKey, createdCount };
}

export async function assertCategoryInCollection(
  userId: string,
  collectionId: string,
  categoryId: string,
  executor: DbExecutor = db,
) {
  const [category] = await executor
    .select({ id: categoryTable.id })
    .from(categoryTable)
    .where(
      and(
        eq(categoryTable.id, categoryId),
        eq(categoryTable.userId, userId),
        eq(categoryTable.collectionId, collectionId),
      ),
    )
    .limit(1);

  if (!category) {
    throw new Error('Category not found');
  }
}
