import { afterAll, beforeEach } from 'vitest';

import { db } from '@/lib/db';
import { resetDatabase } from '@/test/reset-database';

beforeEach(resetDatabase);

afterAll(async () => {
  await db.$client.end();
});
