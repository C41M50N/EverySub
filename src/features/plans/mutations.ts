import { useMutation, useQueryClient } from '@tanstack/react-query';

import { smartImportStatusQueryKey } from '@/features/imports/queries';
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
        queryClient.invalidateQueries({ queryKey: planQueryKey }),
        queryClient.invalidateQueries({ queryKey: notificationsQueryKey }),
        queryClient.invalidateQueries({ queryKey: smartImportStatusQueryKey }),
        queryClient.invalidateQueries({ queryKey: onboardingQueryKey }),
      ]),
  });
}
