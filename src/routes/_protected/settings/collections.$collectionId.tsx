import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { ChevronDownIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RenameCollectionDialog } from '@/features/collections/components/rename-collection-dialog';
import { useDeleteCollection } from '@/features/collections/mutations';
import { collectionsQueryOptions } from '@/features/collections/queries';
import {
  CollectionNotificationBanners,
  InclusionCard,
  RoutesCard,
} from '@/features/notifications/components/collection-notifications';
import { collectionNotificationsQueryOptions } from '@/features/notifications/queries';
import {
  canDeliver,
  getReminderDestinations,
} from '@/features/notifications/reminder-setup';
import { ReminderSetupGuide } from '@/features/onboarding/components/reminder-setup-guide';
import { validateCollectionSettingsSearch } from '@/features/onboarding/search';
import { DevPlanCard } from '@/features/plans/components/dev-plan-card';
import {
  SettingsPage,
  SettingsPageHeader,
} from '@/features/settings/components/settings-page';
import { SeedDataCard } from '@/features/subscriptions/components/seed-data-card';
import type { SubscriptionTransferFormat } from '@/features/subscriptions/export';
import { track } from '@/lib/analytics';
import { formatDocumentTitle } from '@/lib/document-title';
import { isDev } from '@/lib/env';

export const Route = createFileRoute(
  '/_protected/settings/collections/$collectionId',
)({
  validateSearch: validateCollectionSettingsSearch,
  remountDeps: ({ params }) => params.collectionId,
  loader: async ({ context, params }) => {
    const collections = await context.queryClient.fetchQuery({
      ...collectionsQueryOptions(),
      staleTime: 0,
    });
    const collection = collections.find(
      (candidate) => candidate.id === params.collectionId,
    );

    if (!collection) {
      const [first] = collections;

      if (first) {
        throw redirect({
          to: '/settings/collections/$collectionId',
          params: { collectionId: first.id },
          replace: true,
        });
      }

      throw redirect({ to: '/settings/general', replace: true });
    }

    await context.queryClient.ensureQueryData(
      collectionNotificationsQueryOptions(params.collectionId),
    );

    return { collection };
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: formatDocumentTitle(
          loaderData?.collection
            ? `${loaderData.collection.name} · Settings · EverySub`
            : 'Settings · EverySub',
        ),
      },
    ],
  }),
  component: CollectionSettingsPage,
});

function CollectionSettingsPage() {
  const { collectionId } = Route.useParams();
  const { setup } = Route.useSearch();
  const navigate = useNavigate();
  const guided = setup === 'reminders';
  const { data } = useSuspenseQuery(
    collectionNotificationsQueryOptions(collectionId),
  );
  const { data: collections } = useSuspenseQuery(collectionsQueryOptions());
  const activeCollection = collections.find(
    (candidate) => candidate.id === collectionId,
  );

  useEffect(() => {
    if (activeCollection) {
      return;
    }

    const [first] = collections;

    if (first) {
      void navigate({
        to: '/settings/collections/$collectionId',
        params: { collectionId: first.id },
        replace: true,
      });
    } else {
      void navigate({ to: '/settings/general', replace: true });
    }
  }, [activeCollection, collections, navigate]);

  if (!activeCollection) {
    return null;
  }

  const collection = activeCollection;
  const canDelete = collections.length > 1;
  const accountSettingsSearch = guided ? { remindersFor: collectionId } : {};

  return (
    <SettingsPage>
      <SettingsPageHeader
        eyebrow="Collections"
        title={collection.name}
        description={`Choose where ${collection.name} sends renewal reminders and monthly overviews, and which of its subscriptions may appear. ${canDelete ? 'Rename, export, or delete it below.' : 'Rename or export it below.'}`}
      />

      {guided && data.notificationsEnabled ? (
        <ReminderSetupGuide
          step="collection"
          collection={data.collection}
          progress={{
            schedule: data.schedule,
            deliverableDestinations: data.destinations.filter(canDeliver),
            reminderDestinations: getReminderDestinations(data),
          }}
        />
      ) : null}

      <CollectionNotificationBanners
        data={data}
        accountSettingsSearch={accountSettingsSearch}
      />
      <RoutesCard data={data} accountSettingsSearch={accountSettingsSearch} />
      <InclusionCard data={data} />
      <ManageCollectionCard collection={collection} collections={collections} />

      {isDev() ? (
        <section className="flex flex-col gap-3 border-t pt-6">
          <h2 className="font-heading text-base font-semibold">Developer</h2>
          <DevPlanCard />
          <SeedDataCard collectionId={collectionId} />
        </section>
      ) : null}
    </SettingsPage>
  );
}

type CollectionSummary = { id: string; name: string };

function ManageCollectionCard({
  collection,
  collections,
}: {
  collection: CollectionSummary;
  collections: CollectionSummary[];
}) {
  const navigate = useNavigate();
  const deleteCollection = useDeleteCollection();
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const canDelete = collections.length > 1;

  function handleExport(format: SubscriptionTransferFormat) {
    const params = new URLSearchParams({ format, collectionId: collection.id });
    const anchor = document.createElement('a');
    anchor.href = `/api/subscriptions/export?${params.toString()}`;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    track('subscriptions_exported', { format });
  }

  function handleConfirmDelete() {
    deleteCollection.mutate(collection.id, {
      onSuccess: () => {
        toast.success(`Collection “${collection.name}” deleted`);
        setDeleteOpen(false);

        const remaining = collections.find(
          (candidate) => candidate.id !== collection.id,
        );

        if (remaining) {
          void navigate({
            to: '/settings/collections/$collectionId',
            params: { collectionId: remaining.id },
            replace: true,
          });
        } else {
          void navigate({ to: '/settings/general', replace: true });
        }
      },
      onError: (error) => {
        setDeleteOpen(false);
        toast.error(error.message);
      },
    });
  }

  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-4 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Manage collection</h2>
          <p className="text-sm text-pretty text-muted-foreground">
            {canDelete
              ? `Rename or export ${collection.name}. Deleting it permanently removes its subscriptions.`
              : `Rename or export ${collection.name}. You need at least one collection, so ${collection.name} can’t be deleted.`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRenameOpen(true)}
          >
            Rename
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="outline" size="sm" />}
            >
              Export
              <ChevronDownIcon data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => handleExport('csv')}>
                  Export CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport('json')}>
                  Export JSON
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <Button
            variant="outline"
            size="sm"
            className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive disabled:border-border disabled:text-muted-foreground"
            disabled={!canDelete}
            onClick={() => setDeleteOpen(true)}
          >
            Delete
          </Button>
        </div>
      </CardContent>

      <RenameCollectionDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        collection={collection}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete collection?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes “{collection.name}” and all of its
              subscriptions. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteCollection.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleteCollection.isPending}
            >
              {deleteCollection.isPending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
