import type { DestinationHealth } from '@/features/notifications/server';
import type { NotificationKind } from '@/lib/db/notification-schema';

type DestinationState = { paused: boolean; health: DestinationHealth };

export function canDeliver(destination: DestinationState): boolean {
  return !destination.paused && destination.health !== 'needs_attention';
}

export function getReminderDestinations<
  Destination extends DestinationState & {
    collectionRoutes: Record<NotificationKind, boolean>;
  },
>(data: { schedule: object | null; destinations: Destination[] }): Destination[] {
  if (!data.schedule) {
    return [];
  }

  return data.destinations.filter(
    (destination) => destination.collectionRoutes.renewal_reminder && canDeliver(destination),
  );
}
