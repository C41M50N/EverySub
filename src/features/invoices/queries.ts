import { queryOptions } from '@tanstack/react-query';

import { listInvoicesByCollection } from '@/features/invoices/api';

export type CollectionInvoiceRange = {
  collectionId: string;
  startDate: string;
  endDate: string;
};

function collectionInvoicesQueryKey(input: CollectionInvoiceRange) {
  return ['invoices', 'by-collection', input.collectionId, input.startDate, input.endDate] as const;
}

export function collectionInvoicesQueryOptions(input: CollectionInvoiceRange) {
  return queryOptions({
    queryKey: collectionInvoicesQueryKey(input),
    queryFn: () => listInvoicesByCollection({ data: input }),
  });
}
