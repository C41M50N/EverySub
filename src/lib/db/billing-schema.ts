import { boolean, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { user } from '@/lib/db/auth-schema';

export const billingPlanEnum = pgEnum('billing_plan', ['free', 'pro']);

export const billingIntervalEnum = pgEnum('billing_interval', ['month', 'year']);

export type BillingPlan = (typeof billingPlanEnum.enumValues)[number];
export type BillingInterval = (typeof billingIntervalEnum.enumValues)[number];

export const billingAccountTable = pgTable('billing_accounts', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  polarCustomerId: text('polar_customer_id').unique(),
  plan: billingPlanEnum('plan').notNull().default('free'),
  subscriptionId: text('subscription_id'),
  subscriptionStatus: text('subscription_status'),
  billingInterval: billingIntervalEnum('billing_interval'),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  lastEventTimestamp: timestamp('last_event_timestamp', { withTimezone: true }),
  syncedAt: timestamp('synced_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const polarWebhookEventTable = pgTable('polar_webhook_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
});
