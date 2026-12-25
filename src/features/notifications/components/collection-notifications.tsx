import { Link } from '@tanstack/react-router';
import { ArrowRightIcon, BellIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DESTINATION_TYPE_LABELS,
  DestinationHealthBadge,
  DestinationTypeIcon,
  NOTIFICATION_KIND_LABELS,
} from '@/features/notifications/components/destination-display';
import {
  InclusionList,
  type InclusionSubscription,
} from '@/features/notifications/components/inclusion-list';
import {
  RouteReviewDialog,
  type RouteReviewTarget,
} from '@/features/notifications/components/route-review-dialog';
import {
  useSetRoute,
  useSetSubscriptionsInclusion,
} from '@/features/notifications/mutations';
import {
  type CollectionDestinationRecord,
  type CollectionNotificationsData,
} from '@/features/notifications/queries';
import {
  isAttentionHealth,
  partitionSubscriptionsByInclusion,
  sortDestinationsByAttention,
} from '@/features/notifications/summary';
import { getTimeZoneAbbreviation } from '@/features/notifications/time';
import type { NotificationSettingsSearch } from '@/features/onboarding/search';
import { PLAN_PRICING } from '@/features/plans/config';
import { ProUpgradeBanner } from '@/features/settings/components/settings-page';
import {
  notificationKindEnum,
  type NotificationKind,
} from '@/lib/db/notification-schema';

const KINDS = notificationKindEnum.enumValues;

export function CollectionNotificationBanners({
  data,
  accountSettingsSearch,
}: {
  data: CollectionNotificationsData;
  accountSettingsSearch: NotificationSettingsSearch;
}) {
  if (!data.notificationsEnabled) {
    return (
      <ProUpgradeBanner
        description={
          data.destinations.length > 0
            ? `Routes for ${data.collection.name} are paused and kept intact. Upgrade ($${PLAN_PRICING.pro.monthlyPriceUsd}/month or $${PLAN_PRICING.pro.annualPriceUsd}/year) to resume delivery.`
            : `Upgrade ($${PLAN_PRICING.pro.monthlyPriceUsd}/month or $${PLAN_PRICING.pro.annualPriceUsd}/year) to send renewal reminders and monthly overviews from ${data.collection.name}.`
        }
      />
    );
  }

  if (data.schedule) {
    return null;
  }

  return (
    <Alert>
      <BellIcon />
      <AlertTitle>Choose your time zone first</AlertTitle>
      <AlertDescription>
        Notifications send at 9:00 AM in your time zone.{' '}
        <Link to="/settings/notifications" search={accountSettingsSearch}>
          Set up notifications
        </Link>{' '}
        to turn on routes.
      </AlertDescription>
    </Alert>
  );
}

export function RoutesCard({
  data,
  accountSettingsSearch,
}: {
  data: CollectionNotificationsData;
  accountSettingsSearch: NotificationSettingsSearch;
}) {
  const setRoute = useSetRoute();
  const [review, setReview] = useState<RouteReviewTarget | null>(null);
  const schedule = data.schedule;

  function handleToggle(
    destination: CollectionDestinationRecord,
    kind: NotificationKind,
    enabled: boolean,
  ) {
    const pairIsRouted = KINDS.some(
      (other) => destination.collectionRoutes[other],
    );

    if (enabled && !pairIsRouted) {
      setReview({ destination, kind });
      return;
    }

    setRoute.mutate(
      {
        collectionId: data.collection.id,
        destinationId: destination.id,
        kind,
        enabled,
      },
      {
        onSuccess: () =>
          toast.success(
            `${NOTIFICATION_KIND_LABELS[kind]} ${enabled ? 'on' : 'off'} for “${destination.name}”`,
          ),
        onError: (error) => toast.error(error.message),
      },
    );
  }

  return (
    <Card size="sm" className="gap-0 pb-0">
      <CardHeader className="border-b pb-(--card-spacing)">
        <CardTitle>Delivery routes</CardTitle>
        <CardDescription>
          {schedule
            ? `Reminders send at 9:00 AM ${getTimeZoneAbbreviation(schedule.timeZone)}, ${schedule.reminderLeadDays} ${schedule.reminderLeadDays === 1 ? 'day' : 'days'} before each charge. Overviews send on the 1st.`
            : 'Each route is off until you turn it on.'}
        </CardDescription>
        <CardAction>
          <Button
            variant="link"
            size="sm"
            className="h-auto px-0"
            nativeButton={false}
            render={
              <Link
                to="/settings/notifications"
                search={accountSettingsSearch}
              />
            }
          >
            Manage destinations
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="p-0">
        {data.destinations.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BellIcon />
              </EmptyMedia>
              <EmptyTitle>No destinations yet</EmptyTitle>
              <EmptyDescription>
                Add email, a Discord webhook, or your own webhook in
                notification settings, then choose what this collection sends
                there.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                nativeButton={false}
                render={
                  <Link
                    to="/settings/notifications"
                    search={accountSettingsSearch}
                  />
                }
              >
                Add a destination
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-(--card-spacing) text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Destination
                </TableHead>
                {KINDS.map((kind) => (
                  <TableHead
                    key={kind}
                    className="w-32 text-[11px] font-semibold tracking-wider whitespace-normal text-muted-foreground uppercase sm:w-40"
                  >
                    {NOTIFICATION_KIND_LABELS[kind]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortDestinationsByAttention(data.destinations).map(
                (destination) => (
                  <TableRow key={destination.id}>
                    <TableCell className="pl-(--card-spacing) whitespace-normal">
                      <div className="flex items-center gap-3">
                        <DestinationTypeIcon
                          type={destination.type}
                          className="size-8"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {destination.name}
                            </span>
                            {destination.health === 'paused' ||
                            isAttentionHealth(destination.health) ? (
                              <DestinationHealthBadge
                                health={destination.health}
                              />
                            ) : null}
                          </div>
                          <span className="block truncate text-xs text-muted-foreground">
                            {destination.type === 'email'
                              ? `Email · ${destination.target}`
                              : DESTINATION_TYPE_LABELS[destination.type]}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    {KINDS.map((kind) => {
                      const checked = destination.collectionRoutes[kind];
                      const emailBlocked =
                        destination.type === 'email' &&
                        !data.emailAvailable &&
                        !checked;
                      const planBlocked = !data.notificationsEnabled;

                      return (
                        <TableCell key={kind}>
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={checked}
                              onCheckedChange={(enabled) =>
                                handleToggle(destination, kind, enabled)
                              }
                              disabled={
                                setRoute.isPending ||
                                (!checked && !schedule) ||
                                emailBlocked ||
                                planBlocked
                              }
                              aria-label={`Send ${NOTIFICATION_KIND_LABELS[kind].toLowerCase()} for ${data.collection.name} to ${destination.name}`}
                            />
                            <span className="text-xs text-muted-foreground">
                              {emailBlocked
                                ? 'Unavailable'
                                : checked
                                  ? data.notificationsEnabled
                                    ? 'On'
                                    : 'Paused'
                                  : 'Off'}
                            </span>
                          </div>
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <RouteReviewDialog
        target={review}
        onOpenChange={(open) => {
          if (!open) {
            setReview(null);
          }
        }}
        data={data}
      />
    </Card>
  );
}

export function InclusionCard({ data }: { data: CollectionNotificationsData }) {
  const setInclusion = useSetSubscriptionsInclusion();
  const [reviewOpen, setReviewOpen] = useState(false);
  const { included, excluded } = partitionSubscriptionsByInclusion(
    data.subscriptions,
  );
  const total = data.subscriptions.length;

  function handleChange(subscription: InclusionSubscription, next: boolean) {
    const label = `“${subscription.name}”`;

    setInclusion.mutate(
      { subscriptionIds: [subscription.id], included: next },
      {
        onSuccess: () =>
          toast.success(
            next
              ? `${label} can appear in notifications`
              : `${label} won’t appear in notifications`,
          ),
        onError: (error) => toast.error(error.message),
      },
    );
  }

  return (
    <Card size="sm" className="gap-0 pb-0">
      <CardHeader className="border-b pb-(--card-spacing)">
        <CardTitle>Subscriptions in notifications</CardTitle>
        <CardDescription>
          Excluded subscriptions never appear in reminders or overviews.
        </CardDescription>
        {total > 0 ? (
          <CardAction
            className="text-sm text-muted-foreground tabular-nums"
            aria-live="polite"
          >
            {included.length} of {total} included
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {total === 0 ? (
          <p className="px-(--card-spacing) py-4 text-sm text-muted-foreground">
            No subscriptions in this collection yet. New subscriptions are
            included unless you turn them off.
          </p>
        ) : excluded.length === 0 ? (
          <p className="px-(--card-spacing) py-4 text-sm text-muted-foreground">
            All {total} {total === 1 ? 'subscription is' : 'subscriptions are'}{' '}
            included in notifications.
          </p>
        ) : (
          <InclusionList
            subscriptions={excluded}
            isIncluded={(subscription) => subscription.notificationsIncluded}
            onChange={handleChange}
            disabled={setInclusion.isPending}
          />
        )}
      </CardContent>
      {total > 0 ? (
        <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/40 py-3 [.border-t]:pt-3">
          <p className="text-xs text-muted-foreground tabular-nums">
            {excluded.length > 0
              ? `${excluded.length} excluded · All other ${included.length} ${included.length === 1 ? 'subscription is' : 'subscriptions are'} included`
              : `All ${total} ${total === 1 ? 'subscription is' : 'subscriptions are'} included`}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setReviewOpen(true)}
          >
            Review all {total}
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </CardFooter>
      ) : null}

      <Sheet open={reviewOpen} onOpenChange={setReviewOpen}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-md">
          <InclusionReviewSheetBody
            data={data}
            onChange={handleChange}
            disabled={setInclusion.isPending}
          />
        </SheetContent>
      </Sheet>
    </Card>
  );
}

/** Mounts each time the sheet opens, so the search starts empty. */
function InclusionReviewSheetBody({
  data,
  onChange,
  disabled,
}: {
  data: CollectionNotificationsData;
  onChange: (subscription: InclusionSubscription, included: boolean) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? data.subscriptions.filter((subscription) =>
        subscription.name.toLowerCase().includes(normalizedQuery),
      )
    : data.subscriptions;
  const includedCount = data.subscriptions.filter(
    (subscription) => subscription.notificationsIncluded,
  ).length;

  return (
    <>
      <SheetHeader className="border-b">
        <SheetTitle>Subscriptions in notifications</SheetTitle>
        <SheetDescription>
          {includedCount} of {data.subscriptions.length} in{' '}
          {data.collection.name} can appear in reminders and overviews.
        </SheetDescription>
        <InputGroup className="mt-2">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search subscriptions"
            aria-label="Search subscriptions"
          />
        </InputGroup>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            No subscriptions match “{query.trim()}”.
          </p>
        ) : (
          <div className="[--card-spacing:--spacing(4)]">
            <InclusionList
              subscriptions={filtered}
              isIncluded={(subscription) => subscription.notificationsIncluded}
              onChange={onChange}
              disabled={disabled}
            />
          </div>
        )}
      </div>
    </>
  );
}
