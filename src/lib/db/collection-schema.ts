import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, unique, uniqueIndex } from 'drizzle-orm/pg-core';

import { generateId } from '@/lib/data-utils';
import { user } from '@/lib/db/auth-schema';

export const COLLECTION_NAME_UNIQUE_CONSTRAINT = 'collections_user_id_name_unique';

export const collectionTable = pgTable(
  'collections',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('collections_user_id_idx').on(table.userId),

    // Pairs userId with the primary key so child tables can enforce ownership via composite FKs.
    unique('collections_user_id_id_unique').on(table.userId, table.id),

    uniqueIndex(COLLECTION_NAME_UNIQUE_CONSTRAINT).on(table.userId, sql`lower(${table.name})`),
  ],
);
