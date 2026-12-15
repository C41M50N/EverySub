import { pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { user } from '@/lib/db/auth-schema';
import { collectionTable } from '@/lib/db/collection-schema';

// The one-time "Set up reminders" invitation. `pending` waits for the next
// dashboard visit, `shown` has been displayed, and `suppressed` means it is
// never offered, such as to accounts that already had subscriptions.
export const reminderInvitationStatusEnum = pgEnum('reminder_invitation_status', ['pending', 'shown', 'suppressed']);

export type ReminderInvitationStatus = (typeof reminderInvitationStatusEnum.enumValues)[number];

export const onboardingTable = pgTable('onboarding', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  // Dashboard opens in onboarding while null; deleting subscriptions later never clears it.
  firstSubscriptionSavedAt: timestamp('first_subscription_saved_at', { withTimezone: true }),
  // The collection that first save went into. Reminder setup hands off to it.
  collectionId: text('collection_id').references(() => collectionTable.id, { onDelete: 'set null' }),
  // Null until the first save decides whether the invitation is offered.
  reminderInvitation: reminderInvitationStatusEnum('reminder_invitation'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});
