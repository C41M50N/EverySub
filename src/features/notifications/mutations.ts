import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';

import { billingQueryKey } from '@/features/billing/queries';
import {
  createEmailDestination,
  createWebhookDestination,
  deleteDestination,
  rotateSigningSecret,
  saveNotificationSchedule,
  sendTestNotification,
  setDestinationPaused,
  setRoute,
  setSubscriptionsInclusion,
  updateDestination,
} from '@/features/notifications/api';
import { notificationsQueryKey } from '@/features/notifications/queries';
import type {
  createWebhookDestinationInputSchema,
  saveNotificationScheduleInputSchema,
  sendTestNotificationInputSchema,
  setRouteInputSchema,
  updateDestinationInputSchema,
} from '@/features/notifications/schema';
import { subscriptionsListQueryKey } from '@/features/subscriptions/queries';
import { track } from '@/lib/analytics';

function useNotificationsMutation<Variables, Result>(
  mutationFn: (variables: Variables) => Promise<Result>,
  options: {
    invalidateSubscriptions?: boolean;
    invalidateBilling?: boolean;
    onSuccess?: (variables: Variables) => void;
    scopeId?: string;
  } = {},
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn,
    scope: options.scopeId ? { id: options.scopeId } : undefined,
    onSuccess: (_result, variables) => {
      options.onSuccess?.(variables);

      return Promise.all([
        queryClient.invalidateQueries({ queryKey: notificationsQueryKey }),
        options.invalidateSubscriptions
          ? queryClient.invalidateQueries({ queryKey: subscriptionsListQueryKey })
          : undefined,
        options.invalidateBilling ? queryClient.invalidateQueries({ queryKey: billingQueryKey }) : undefined,
      ]);
    },
  });
}

export function useSaveNotificationSchedule() {
  return useNotificationsMutation(
    (input: z.infer<typeof saveNotificationScheduleInputSchema>) => saveNotificationSchedule({ data: input }),
    { scopeId: 'notification-schedule' },
  );
}

export function useCreateWebhookDestination() {
  return useNotificationsMutation(
    (input: z.infer<typeof createWebhookDestinationInputSchema>) => createWebhookDestination({ data: input }),
    {
      invalidateBilling: true,
      onSuccess: (input) => track('notification_destination_created', { kind: input.type }),
    },
  );
}

export function useCreateEmailDestination() {
  return useNotificationsMutation((name: string) => createEmailDestination({ data: { name } }), {
    onSuccess: () => track('notification_destination_created', { kind: 'email' }),
  });
}

export function useUpdateDestination() {
  return useNotificationsMutation((input: z.infer<typeof updateDestinationInputSchema>) =>
    updateDestination({ data: input }),
  );
}

export function useSetDestinationPaused() {
  return useNotificationsMutation((input: { destinationId: string; paused: boolean }) =>
    setDestinationPaused({ data: input }),
  );
}

export function useRotateSigningSecret() {
  return useNotificationsMutation((destinationId: string) => rotateSigningSecret({ data: { destinationId } }));
}

export function useDeleteDestination() {
  return useNotificationsMutation((destinationId: string) => deleteDestination({ data: { destinationId } }), {
    invalidateBilling: true,
  });
}

export function useSendTestNotification() {
  return useMutation({
    mutationFn: (input: z.infer<typeof sendTestNotificationInputSchema>) => sendTestNotification({ data: input }),
  });
}

export function useSetRoute() {
  return useNotificationsMutation((input: z.infer<typeof setRouteInputSchema>) => setRoute({ data: input }), {
    invalidateSubscriptions: true,
  });
}

export function useSetSubscriptionsInclusion() {
  return useNotificationsMutation(
    (input: { subscriptionIds: string[]; included: boolean }) => setSubscriptionsInclusion({ data: input }),
    { invalidateSubscriptions: true },
  );
}
