import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import { generateId } from '@/lib/data-utils';
import { user } from '@/lib/db/auth-schema';
import { categoryTable } from '@/lib/db/category-schema';
import { collectionTable } from '@/lib/db/collection-schema';

export const subscriptionStatusEnum = pgEnum('subscription_status', ['active', 'inactive']);

export const subscriptionCostFrequencyEnum = pgEnum('subscription_cost_frequency', [
  'weekly',
  'monthly',
  'yearly',
  'biennially',
]);

export const subscriptionTable = pgTable(
  'subscriptions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    status: subscriptionStatusEnum('status').notNull().default('active'),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    iconRef: text('icon_ref').notNull(),
    categoryId: text('category_id').references(() => categoryTable.id, { onDelete: 'set null' }),
    costAmount: integer('cost_amount').notNull(), // in cents
    costFrequency: subscriptionCostFrequencyEnum('cost_frequency').notNull(),
    nextInvoiceDate: date('next_invoice_date', { mode: 'string' }).notNull(),
    // Whether this subscription's details may appear in outbound notifications.
    // Recorded invoices mirror this value so it survives deletion.
    notificationsIncluded: boolean('notifications_included').notNull().default(true),
    // The earliest reminder send time this subscription's current schedule can
    // use. Creating, rescheduling, reactivating, including, or moving it resets
    // this, so a reminder time that already passed is never caught up.
    remindersEligibleAt: timestamp('reminders_eligible_at', { withTimezone: true }).defaultNow().notNull(),
    collectionId: text('collection_id')
      .notNull()
      .references(() => collectionTable.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('subscriptions_user_id_idx').on(table.userId),
    index('subscriptions_user_collection_id_idx').on(table.userId, table.collectionId),
    index('subscriptions_user_status_idx').on(table.userId, table.status),
    index('subscriptions_category_id_idx').on(table.categoryId),

    // Let other tables prove a referenced subscription belongs to this user.
    // id is already unique; this pairs it with userId for composite foreign keys.
    unique('subscriptions_user_id_id_unique').on(table.userId, table.id),

    // Prevent assigning a subscription to another user's collection.
    foreignKey({
      name: 'subscriptions_user_collection_fk',
      columns: [table.userId, table.collectionId],
      foreignColumns: [collectionTable.userId, collectionTable.id],
    }).onDelete('cascade'),

    check('subscriptions_cost_amount_non_negative', sql`${table.costAmount} >= 0`),
  ],
);
