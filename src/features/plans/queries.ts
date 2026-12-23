import { queryOptions } from '@tanstack/react-query';

import { getPlan } from '@/features/plans/api';

export const planQueryKey = ['plan'] as const;

export function planQueryOptions() {
  return queryOptions({
    queryKey: planQueryKey,
    queryFn: () => getPlan(),
  });
}
