import { drizzle } from 'drizzle-orm/node-postgres';
import { ENV } from 'varlock/env';

export const db = drizzle(ENV.DATABASE_URL);

export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type DbExecutor = typeof db | DbTransaction;
