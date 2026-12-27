import { and, asc, count, desc, eq, gte, lt, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { subscriptionInvoiceTable } from '@/lib/db/invoice-schema';

export type ListInvoicesFilter = {
  collectionId?: string;
  subscriptionId?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
};

function buildInvoiceConditions(userId: string, filters: ListInvoicesFilter) {
  const conditions = [eq(subscriptionInvoiceTable.userId, userId)];

  if (filters.collectionId !== undefined) {
    conditions.push(eq(subscriptionInvoiceTable.collectionId, filters.collectionId));
  }

  if (filters.subscriptionId !== undefined) {
    conditions.push(eq(subscriptionInvoiceTable.subscriptionId, filters.subscriptionId));
  }

  if (filters.startDate !== undefined) {
    conditions.push(gte(subscriptionInvoiceTable.invoiceDate, filters.startDate));
  }

  if (filters.endDate !== undefined) {
    conditions.push(lt(subscriptionInvoiceTable.invoiceDate, filters.endDate));
  }

  return conditions;
}

export async function listMyInvoices(userId: string, filters: ListInvoicesFilter = {}) {
  const query = db
    .select()
    .from(subscriptionInvoiceTable)
    .where(and(...buildInvoiceConditions(userId, filters)))
    .orderBy(
      desc(subscriptionInvoiceTable.invoiceDate),
      desc(subscriptionInvoiceTable.amount),
      asc(subscriptionInvoiceTable.name),
      asc(subscriptionInvoiceTable.id),
    );

  return filters.limit !== undefined ? query.limit(filters.limit) : query;
}

export async function summarizeMyInvoices(
  userId: string,
  filters: Omit<ListInvoicesFilter, 'limit'> = {},
): Promise<{ count: number; totalCents: number }> {
  const [summary] = await db
    .select({
      count: count(),
      totalCents: sql<number>`coalesce(sum(${subscriptionInvoiceTable.amount}), 0)::int`,
    })
    .from(subscriptionInvoiceTable)
    .where(and(...buildInvoiceConditions(userId, filters)));

  return {
    count: summary?.count ?? 0,
    totalCents: summary?.totalCents ?? 0,
  };
}

export async function listMyInvoicesByCollection(
  userId: string,
  input: { collectionId: string; startDate: string; endDate: string },
) {
  return listMyInvoices(userId, input);
}
