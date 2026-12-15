import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import { generateId } from '@/lib/data-utils';
import { user } from '@/lib/db/auth-schema';
import { collectionTable } from '@/lib/db/collection-schema';
import { subscriptionTable } from '@/lib/db/subscription-schema';

export const subscriptionInvoiceTable = pgTable(
  'subscription_invoices',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // Preserve invoice history after a subscription is deleted.
    subscriptionId: text('subscription_id').references(() => subscriptionTable.id, { onDelete: 'set null' }),
    // Snapshot the owning collection so invoices stay collection-scoped after their subscription is deleted.
    collectionId: text('collection_id')
      .notNull()
      .references(() => collectionTable.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    iconRef: text('icon_ref').notNull(),
    category: text('category').notNull(),
    amount: integer('amount').notNull(), // in cents
    invoiceDate: date('invoice_date', { mode: 'string' }).notNull(),
    // Mirrors the subscription's current inclusion choice while it exists, and
    // keeps its final choice after deletion.
    notificationsIncluded: boolean('notifications_included').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('subscription_invoices_user_id_idx').on(table.userId),
    index('subscription_invoices_user_collection_date_idx').on(table.userId, table.collectionId, table.invoiceDate),
    index('subscription_invoices_subscription_id_idx').on(table.subscriptionId),
    index('subscription_invoices_invoice_date_idx').on(table.invoiceDate),
    unique('subscription_invoices_subscription_id_invoice_date_unique').on(table.subscriptionId, table.invoiceDate),

    // Prevent attributing an invoice to another user's collection.
    foreignKey({
      name: 'subscription_invoices_user_collection_fk',
      columns: [table.userId, table.collectionId],
      foreignColumns: [collectionTable.userId, collectionTable.id],
    }).onDelete('cascade'),

    check('subscription_invoices_amount_non_negative', sql`${table.amount} >= 0`),
  ],
);
