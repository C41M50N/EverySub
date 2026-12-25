import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { useEffect } from 'react';

import { AppSidebar } from '@/components/app-sidebar';
import { SidebarProvider } from '@/components/ui/sidebar';
import { collectionsQueryOptions } from '@/features/collections/queries';
import { NotificationAttentionAlert } from '@/features/notifications/components/notification-attention-alert';
import { planQueryOptions } from '@/features/plans/queries';
import { setLastVisitedCollectionId } from '@/features/settings/navigation';

export const Route = createFileRoute('/_protected/c/$collectionId')({
  loader: async ({ context, params }) => {
    const [collections] = await Promise.all([
      context.queryClient.ensureQueryData(collectionsQueryOptions()),
      context.queryClient.ensureQueryData(planQueryOptions()),
    ]);

    const collection = collections.find(
      (candidate) => candidate.id === params.collectionId,
    );

    if (!collection) {
      const [first] = collections;

      if (first) {
        throw redirect({
          to: '/c/$collectionId/dashboard',
          params: { collectionId: first.id },
        });
      }

      throw redirect({ to: '/dashboard' });
    }

    return { collection };
  },
  component: CollectionLayout,
});

function CollectionLayout() {
  const { collectionId } = Route.useParams();

  useEffect(() => {
    setLastVisitedCollectionId(collectionId);
  }, [collectionId]);

  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <AppSidebar />
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <AttentionBanner />
        <Outlet />
      </main>
    </SidebarProvider>
  );
}

function AttentionBanner() {
  return (
    <div className="px-6 pt-6 empty:hidden">
      <NotificationAttentionAlert />
    </div>
  );
}
