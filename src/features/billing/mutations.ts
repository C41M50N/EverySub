import { useMutation, useQueryClient } from '@tanstack/react-query';

import { createCheckoutSession, createPortalSession, syncBillingState } from '@/features/billing/api';
import type { PolarProductKey } from '@/features/billing/polar';
import { billingQueryKey } from '@/features/billing/queries';
import { smartImportStatusQueryKey } from '@/features/imports/queries';
import { mcpQueryKey } from '@/features/mcp/queries';
import { notificationsQueryKey } from '@/features/notifications/queries';
import { onboardingQueryKey } from '@/features/onboarding/queries';
import { planQueryKey } from '@/features/plans/queries';

export function useCreateCheckoutSession() {
  return useMutation({
    mutationFn: (product: PolarProductKey) => createCheckoutSession({ data: { product } }),
  });
}

export function useCreatePortalSession() {
  return useMutation({
    mutationFn: () => createPortalSession(),
  });
}

export function useSyncBillingState() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => syncBillingState(),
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
