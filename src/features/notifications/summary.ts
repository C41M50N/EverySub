import type { DestinationHealth, DestinationRouteSummary } from '@/features/notifications/server';
import type { NotificationKind } from '@/lib/db/notification-schema';

const KIND_ORDER: readonly NotificationKind[] = ['renewal_reminder', 'monthly_overview'];

const SHORT_KIND_LABELS: Record<NotificationKind, string> = {
  renewal_reminder: 'reminders',
  monthly_overview: 'overview',
};

export function isAttentionHealth(health: DestinationHealth): boolean {
  return health === 'needs_attention' || health === 'failing';
}

export function sortDestinationsByAttention<T extends { health: DestinationHealth }>(destinations: readonly T[]): T[] {
  const attention: T[] = [];
  const rest: T[] = [];

  for (const destination of destinations) {
    if (isAttentionHealth(destination.health)) {
      attention.push(destination);
    } else {
      rest.push(destination);
    }
  }

  return [...attention, ...rest];
}

export function countAttentionDestinations(
  destinations: readonly { health: DestinationHealth }[],
  notificationsEnabled: boolean,
): number {
  if (!notificationsEnabled) {
    return 0;
  }

  let total = 0;

  for (const destination of destinations) {
    if (isAttentionHealth(destination.health)) {
      total += 1;
    }
  }

  return total;
}

export function countRoutesByCollection(
  destinations: readonly { routes: readonly Pick<DestinationRouteSummary, 'collectionId'>[] }[],
): Map<string, number> {
  const counts = new Map<string, number>();

  for (const destination of destinations) {
    for (const route of destination.routes) {
      counts.set(route.collectionId, (counts.get(route.collectionId) ?? 0) + 1);
    }
  }

  return counts;
}

export function summarizeCollectionRouting(
  destinations: readonly { routes: readonly Pick<DestinationRouteSummary, 'collectionId'>[] }[],
  totalCollections: number,
): {
  totalRoutes: number;
  routedCollectionCount: number;
  totalCollections: number;
} {
  const counts = countRoutesByCollection(destinations);
  let totalRoutes = 0;

  for (const routeCount of counts.values()) {
    totalRoutes += routeCount;
  }

  return {
    totalRoutes,
    routedCollectionCount: counts.size,
    totalCollections,
  };
}

export function formatUsedByCollections(
  routes: readonly Pick<DestinationRouteSummary, 'collectionName' | 'kind'>[],
  options?: { maxVisible?: number; includeKinds?: boolean },
): string | null {
  if (routes.length === 0) {
    return null;
  }

  const maxVisible = Math.max(0, options?.maxVisible ?? 2);
  const includeKinds = options?.includeKinds ?? false;
  const grouped = new Map<string, Set<NotificationKind>>();

  for (const route of routes) {
    let kinds = grouped.get(route.collectionName);

    if (!kinds) {
      kinds = new Set<NotificationKind>();
      grouped.set(route.collectionName, kinds);
    }

    kinds.add(route.kind);
  }

  const entries = [...grouped.entries()];
  const visible = entries.slice(0, maxVisible).map(([collectionName, kinds]) => {
    if (!includeKinds) {
      return collectionName;
    }

    const kindLabels = KIND_ORDER.filter((kind) => kinds.has(kind)).map((kind) => SHORT_KIND_LABELS[kind]);

    return `${collectionName} (${kindLabels.join(', ')})`;
  });

  const overflowCount = entries.length - visible.length;

  if (overflowCount > 0) {
    visible.push(`+${overflowCount}`);
  }

  return visible.join(', ');
}

export function partitionSubscriptionsByInclusion<T extends { notificationsIncluded: boolean }>(
  subscriptions: readonly T[],
): { included: T[]; excluded: T[] } {
  const included: T[] = [];
  const excluded: T[] = [];

  for (const subscription of subscriptions) {
    if (subscription.notificationsIncluded) {
      included.push(subscription);
    } else {
      excluded.push(subscription);
    }
  }

  return { included, excluded };
}
