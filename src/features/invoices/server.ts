import { and, asc, desc, eq, gte, lt } from 'drizzle-orm';

import { db } from '@/lib/db';
import { subscriptionInvoiceTable } from '@/lib/db/invoice-schema';

export type ListInvoicesFilter = {
  collectionId?: string;
  subscriptionId?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
};

export async function listMyInvoices(userId: string, filters: ListInvoicesFilter = {}) {
  const conditions = [eq(subscriptionInvoiceTable.userId, userId)];

  if (filters.collectionId) {
    conditions.push(eq(subscriptionInvoiceTable.collectionId, filters.collectionId));
  }

  if (filters.subscriptionId) {
    conditions.push(eq(subscriptionInvoiceTable.subscriptionId, filters.subscriptionId));
  }

  if (filters.startDate) {
    conditions.push(gte(subscriptionInvoiceTable.invoiceDate, filters.startDate));
  }

  if (filters.endDate) {
    conditions.push(lt(subscriptionInvoiceTable.invoiceDate, filters.endDate));
  }

  const query = db
    .select()
    .from(subscriptionInvoiceTable)
    .where(and(...conditions))
    .orderBy(
      desc(subscriptionInvoiceTable.invoiceDate),
      desc(subscriptionInvoiceTable.amount),
      asc(subscriptionInvoiceTable.name),
      asc(subscriptionInvoiceTable.id),
    );

  return filters.limit !== undefined ? query.limit(filters.limit) : query;
}

export async function listMyInvoicesByCollection(
  userId: string,
  input: { collectionId: string; startDate: string; endDate: string },
) {
  return listMyInvoices(userId, input);
}
