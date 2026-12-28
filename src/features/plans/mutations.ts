import { useMutation, useQueryClient } from '@tanstack/react-query';

import { billingQueryKey } from '@/features/billing/queries';
import { smartImportStatusQueryKey } from '@/features/imports/queries';
import { mcpQueryKey } from '@/features/mcp/queries';
import { notificationsQueryKey } from '@/features/notifications/queries';
import { onboardingQueryKey } from '@/features/onboarding/queries';
import { setDevPlan } from '@/features/plans/api';
import type { PlanTier } from '@/features/plans/config';
import { planQueryKey } from '@/features/plans/queries';

export function useSetDevPlan() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (tier: PlanTier) => setDevPlan({ data: { tier } }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: billingQueryKey }),
        queryClient.invalidateQueries({ queryKey: planQueryKey }),
        queryClient.invalidateQueries({ queryKey: notificationsQueryKey }),
        queryClient.invalidateQueries({ queryKey: mcpQueryKey }),
        queryClient.invalidateQueries({ queryKey: smartImportStatusQueryKey }),
        queryClient.invalidateQueries({ queryKey: onboardingQueryKey }),
      ]),
  });
}
