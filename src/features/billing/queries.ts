import { queryOptions } from '@tanstack/react-query';

import { getBillingSummary } from '@/features/billing/api';

export const billingQueryKey = ['billing', 'summary'] as const;

export function billingSummaryQueryOptions() {
  return queryOptions({
    queryKey: billingQueryKey,
    queryFn: () => getBillingSummary(),
  });
}
