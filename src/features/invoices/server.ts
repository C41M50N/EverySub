import { and, asc, desc, eq, gte, lt } from 'drizzle-orm';

import { db } from '@/lib/db';
import { subscriptionInvoiceTable } from '@/lib/db/invoice-schema';

export async function listMyInvoicesByCollection(
  userId: string,
  input: { collectionId: string; startDate: string; endDate: string },
) {
  return db
    .select()
    .from(subscriptionInvoiceTable)
    .where(
      and(
        eq(subscriptionInvoiceTable.userId, userId),
        eq(subscriptionInvoiceTable.collectionId, input.collectionId),
        gte(subscriptionInvoiceTable.invoiceDate, input.startDate),
        lt(subscriptionInvoiceTable.invoiceDate, input.endDate),
      ),
    )
    .orderBy(
      desc(subscriptionInvoiceTable.invoiceDate),
      desc(subscriptionInvoiceTable.amount),
      asc(subscriptionInvoiceTable.name),
      asc(subscriptionInvoiceTable.id),
    );
}
