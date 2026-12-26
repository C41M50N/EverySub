import { createServerFn } from '@tanstack/react-start';

import { requireAuthMiddleware } from '@/features/auth/middleware';
import { listInvoicesByCollectionInputSchema } from '@/features/invoices/schema';
import { listMyInvoicesByCollection } from '@/features/invoices/server';

export const listInvoicesByCollection = createServerFn({ method: 'GET' })
  .middleware([requireAuthMiddleware])
  .validator(listInvoicesByCollectionInputSchema)
  .handler(async ({ context: { auth }, data }) => listMyInvoicesByCollection(auth.userId, data));
