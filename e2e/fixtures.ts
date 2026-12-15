import { createHmac, randomBytes } from 'node:crypto';

import { test as base, type BrowserContext } from '@playwright/test';
import { addDays, format } from 'date-fns';
import { ENV } from 'varlock/env';

import { createMySubscription } from '@/features/subscriptions/server';
import { generateId } from '@/lib/data-utils';
import { db } from '@/lib/db';
import { session as sessionTable } from '@/lib/db/auth-schema';
import { seedAccount, seedUser } from '@/test/db';

export { expect } from '@playwright/test';

// No `__Secure-` prefix because BETTER_AUTH_URL in .env.test is plain HTTP.
const SESSION_COOKIE_NAME = 'better-auth.session_token';
const SESSION_DAYS = 7;

async function signIn(context: BrowserContext, baseURL: string | undefined, userId: string) {
  if (!baseURL) {
    throw new Error('Browser tests need `use.baseURL` in playwright.config.ts.');
  }

  const token = randomBytes(32).toString('base64url');
  const now = new Date();

  await db.insert(sessionTable).values({
    id: generateId(),
    token,
    userId,
    expiresAt: addDays(now, SESSION_DAYS),
    updatedAt: now,
  });

  // Matches better-call's signed cookie format.
  const signature = createHmac('sha256', ENV.BETTER_AUTH_SECRET).update(token).digest('base64');

  await context.addCookies([
    {
      name: SESSION_COOKIE_NAME,
      value: encodeURIComponent(`${token}.${signature}`),
      url: baseURL,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

type TrackedSubscription = {
  name: string;
  monthlyCostCents: number;
};

type Fixtures = {
  signInAsNewUser: () => Promise<void>;
  /** Seeds a Personal collection (via `seedAccount`); passing `tracking` also completes onboarding. */
  signInAsAccount: (options?: { tracking?: TrackedSubscription[] }) => Promise<{ collectionId: string }>;
};

type WorkerFixtures = {
  database: void;
};

export const test = base.extend<Fixtures, WorkerFixtures>({
  // The seed helpers share one connection pool per worker. Closing it lets the
  // worker exit as soon as its tests are done.
  database: [
    // Playwright reads fixture dependencies from this destructuring pattern.
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use();
      await db.$client.end();
    },
    { scope: 'worker', auto: true },
  ],

  signInAsNewUser: async ({ context, baseURL }, use) => {
    await use(async () => {
      const user = await seedUser();
      await signIn(context, baseURL, user.id);
    });
  },

  signInAsAccount: async ({ context, baseURL }, use) => {
    await use(async ({ tracking = [] } = {}) => {
      const { userId, collectionId } = await seedAccount();

      for (const subscription of tracking) {
        await createMySubscription({
          userId,
          collectionId,
          name: subscription.name,
          iconRef: '',
          costAmount: subscription.monthlyCostCents,
          costFrequency: 'monthly',
          nextInvoiceDate: format(new Date(), 'yyyy-MM-dd'),
        });
      }

      await signIn(context, baseURL, userId);

      return { collectionId };
    });
  },
});
