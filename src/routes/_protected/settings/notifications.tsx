import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRightIcon, WaypointsIcon } from 'lucide-react';

import { collectionsQueryOptions } from '@/features/collections/queries';
import { DestinationsCard } from '@/features/notifications/components/destinations-card';
import { ScheduleCard } from '@/features/notifications/components/schedule-card';
import {
  notificationSettingsQueryOptions,
  type NotificationSettingsData,
} from '@/features/notifications/queries';
import { canDeliver } from '@/features/notifications/reminder-setup';
import {
  countRoutesByCollection,
  summarizeCollectionRouting,
} from '@/features/notifications/summary';
import { ReminderSetupGuide } from '@/features/onboarding/components/reminder-setup-guide';
import { validateNotificationSettingsSearch } from '@/features/onboarding/search';
import { PLAN_PRICING } from '@/features/plans/config';
import {
  ProUpgradeBanner,
  SettingsPage,
  SettingsPageHeader,
} from '@/features/settings/components/settings-page';
import { formatDocumentTitle } from '@/lib/document-title';

export const Route = createFileRoute('/_protected/settings/notifications')({
  validateSearch: validateNotificationSettingsSearch,
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(notificationSettingsQueryOptions()),
      context.queryClient.ensureQueryData(collectionsQueryOptions()),
    ]),
  head: () => ({
    meta: [{ title: formatDocumentTitle('Notifications · EverySub') }],
  }),
  component: NotificationSettingsPage,
});

function NotificationSettingsPage() {
  const { remindersFor } = Route.useSearch();
  const { data } = useSuspenseQuery(notificationSettingsQueryOptions());
  const { data: collections } = useSuspenseQuery(collectionsQueryOptions());
  const showConfiguredSections =
    data.notificationsEnabled && data.schedule !== null;

  return (
    <SettingsPage>
      <SettingsPageHeader
        eyebrow="Account"
        title="Notifications"
        description="Reminders are based on the renewal dates you’ve entered. EverySub never sees or confirms actual payments."
      />

      {!data.notificationsEnabled ? (
        <ProUpgradeBanner
          description={
            data.destinations.length > 0
              ? `Your destinations and collection routes are paused and kept intact. Upgrade ($${PLAN_PRICING.pro.monthlyPriceUsd}/month or $${PLAN_PRICING.pro.annualPriceUsd}/year) to resume renewal reminders and monthly overviews.`
              : `Upgrade ($${PLAN_PRICING.pro.monthlyPriceUsd}/month or $${PLAN_PRICING.pro.annualPriceUsd}/year) to get renewal reminders and monthly overviews by email, Discord, or webhook.`
          }
        />
      ) : null}
      {remindersFor && data.notificationsEnabled ? (
        <AccountReminderSetup collectionId={remindersFor} data={data} />
      ) : null}
      <ScheduleCard
        schedule={data.schedule}
        notificationsEnabled={data.notificationsEnabled}
      />
      <DestinationsCard data={data} />

      {showConfiguredSections && collections.length > 0 ? (
        <CollectionRoutingStrip data={data} collections={collections} />
      ) : null}

      {showConfiguredSections ? (
        <section
          aria-label="How delivery works"
          className="grid gap-6 border-t pt-6 text-sm sm:grid-cols-2"
        >
          <div className="flex flex-col gap-1">
            <h2 className="font-medium">
              One message per destination, per day
            </h2>
            <p className="text-pretty text-muted-foreground">
              Renewals due the same day arrive as one reminder, so a busy day
              never floods your inbox or channel.
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="font-medium">Retries, then a pause</h2>
            <p className="text-pretty text-muted-foreground">
              Failed deliveries retry for about an hour. A destination that
              rejects a notification, or keeps failing, pauses until you resume
              it. Resuming doesn’t resend what was missed.
            </p>
          </div>
        </section>
      ) : null}
    </SettingsPage>
  );
}

function CollectionRoutingStrip({
  data,
  collections,
}: {
  data: NotificationSettingsData;
  collections: { id: string; name: string }[];
}) {
  const summary = summarizeCollectionRouting(
    data.destinations,
    collections.length,
  );
  const routeCounts = countRoutesByCollection(data.destinations);
  const target =
    collections.find((collection) => !routeCounts.has(collection.id)) ??
    collections[0];

  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center">
      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border"
        aria-hidden
      >
        <WaypointsIcon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-medium">Collection routing</h2>
        <p className="text-xs text-muted-foreground">
          Each collection chooses what it sends where.{' '}
          {summary.totalRoutes === 0
            ? 'No routes configured yet.'
            : summary.routedCollectionCount === summary.totalCollections
              ? `${summary.totalRoutes} ${summary.totalRoutes === 1 ? 'route' : 'routes'} across ${summary.totalCollections} ${summary.totalCollections === 1 ? 'collection' : 'collections'}.`
              : `${summary.totalRoutes} ${summary.totalRoutes === 1 ? 'route' : 'routes'} across ${summary.routedCollectionCount} of ${summary.totalCollections} collections.`}
        </p>
      </div>
      {target ? (
        <Link
          to="/settings/collections/$collectionId"
          params={{ collectionId: target.id }}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          Set up {target.name}
          <ArrowRightIcon className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </section>
  );
}

function AccountReminderSetup({
  collectionId,
  data,
}: {
  collectionId: string;
  data: NotificationSettingsData;
}) {
  const { data: collections } = useSuspenseQuery(collectionsQueryOptions());
  const collection = collections.find(
    (candidate) => candidate.id === collectionId,
  );

  if (!collection) {
    return null;
  }

  const deliverableDestinations = data.destinations.filter(canDeliver);

  return (
    <ReminderSetupGuide
      step="account"
      collection={collection}
      progress={{
        schedule: data.schedule,
        deliverableDestinations,
        reminderDestinations: deliverableDestinations.filter((destination) =>
          destination.routes.some(
            (route) =>
              route.collectionId === collection.id &&
              route.kind === 'renewal_reminder',
          ),
        ),
      }}
    />
  );
}
