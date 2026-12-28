import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useRouteContext,
} from '@tanstack/react-router';
import {
  ArrowLeftIcon,
  BellIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  CreditCardIcon,
  GalleryVerticalEndIcon,
  LockIcon,
  LogOutIcon,
  SparklesIcon,
  TerminalIcon,
  UserIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { DevEnvironmentBadge } from '@/components/dev-environment-badge';
import { MenuActionItem } from '@/components/menu-action-item';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getUserAvatarUrl } from '@/features/auth/avatar';
import { signOut } from '@/features/auth/sign-out';
import { collectionsQueryOptions } from '@/features/collections/queries';
import { notificationDestinationsQueryOptions } from '@/features/notifications/queries';
import {
  countAttentionDestinations,
  countRoutesByCollection,
} from '@/features/notifications/summary';
import { useSetDevPlan } from '@/features/plans/mutations';
import { planQueryOptions } from '@/features/plans/queries';
import { PlanPill } from '@/features/settings/components/settings-page';
import {
  getLastVisitedCollectionId,
  resolveSettingsBackCollection,
} from '@/features/settings/navigation';
import { isDev } from '@/lib/env';
import { cn } from '@/lib/utils';

export type SettingsBackTarget = { id: string; name: string } | null;

export function useSettingsBackTarget(): SettingsBackTarget {
  const { data: collections } = useSuspenseQuery(collectionsQueryOptions());
  const params = useParams({ strict: false });

  return resolveSettingsBackCollection({
    collections,
    lastVisitedCollectionId: getLastVisitedCollectionId(),
    activeSettingsCollectionId: params.collectionId ?? null,
  });
}

export function SettingsBackLink({
  backTarget,
  className,
}: {
  backTarget: SettingsBackTarget;
  className?: string;
}) {
  const label = backTarget ? `Back to ${backTarget.name}` : 'Back to EverySub';
  const linkProps = backTarget
    ? ({
        to: '/c/$collectionId/dashboard',
        params: { collectionId: backTarget.id },
      } as const)
    : ({ to: '/dashboard' } as const);

  return (
    <Link
      {...linkProps}
      className={cn(
        'flex min-w-0 items-center gap-2 rounded-md text-sm font-medium text-sidebar-foreground/80 outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring',
        className,
      )}
    >
      <ArrowLeftIcon className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </Link>
  );
}

const navItemClassName =
  'flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-sidebar-foreground/80 outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0';

function NavGroupLabel({ id, children }: { id: string; children: string }) {
  return (
    <h2
      id={id}
      className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
    >
      {children}
    </h2>
  );
}

export function SettingsRail({
  backTarget,
  onNavigate,
}: {
  backTarget: SettingsBackTarget;
  onNavigate?: () => void;
}) {
  const { data: collections } = useSuspenseQuery(collectionsQueryOptions());
  const { data: plan } = useQuery(planQueryOptions());
  const { data: destinations } = useQuery(
    notificationDestinationsQueryOptions(),
  );
  const notificationsEnabled = plan?.limits.notificationsEnabled ?? true;
  const mcpEnabled = plan?.limits.mcpEnabled ?? true;
  const attentionCount = countAttentionDestinations(
    destinations ?? [],
    notificationsEnabled,
  );
  const routeCounts = countRoutesByCollection(destinations ?? []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <SettingsBackLink backTarget={backTarget} />
          <DevEnvironmentBadge />
        </div>
        <kbd className="hidden h-5 shrink-0 items-center rounded border bg-background px-1.5 font-sans text-[10px] font-medium text-muted-foreground md:inline-flex">
          Esc
        </kbd>
      </div>
      <div className="mx-4 h-px bg-sidebar-border" />

      <nav
        aria-label="Settings"
        className="flex flex-1 flex-col gap-5 overflow-y-auto px-2 py-4"
      >
        <section aria-labelledby="settings-nav-account">
          <NavGroupLabel id="settings-nav-account">Account</NavGroupLabel>
          <ul className="flex flex-col gap-0.5">
            <li>
              <Link
                to="/settings/general"
                className={navItemClassName}
                onClick={onNavigate}
              >
                <UserIcon aria-hidden />
                <span className="flex-1">General</span>
              </Link>
            </li>
            <li>
              <Link
                to="/settings/notifications"
                className={navItemClassName}
                onClick={onNavigate}
              >
                <BellIcon aria-hidden />
                <span className="flex-1">Notifications</span>
                {!notificationsEnabled ? (
                  <span className="inline-flex h-5 items-center gap-1 rounded-md border bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">
                    <LockIcon className="size-3" aria-hidden />
                    Pro
                  </span>
                ) : attentionCount > 0 ? (
                  <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-semibold text-white tabular-nums">
                    {attentionCount}
                    <span className="sr-only">
                      {attentionCount === 1
                        ? ' destination needs attention'
                        : ' destinations need attention'}
                    </span>
                  </span>
                ) : null}
              </Link>
            </li>
            <li>
              <Link
                to="/settings/mcp"
                className={navItemClassName}
                onClick={onNavigate}
              >
                <TerminalIcon aria-hidden />
                <span className="flex-1">MCP</span>
                {!mcpEnabled ? (
                  <span className="inline-flex h-5 items-center gap-1 rounded-md border bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">
                    <LockIcon className="size-3" aria-hidden />
                    Pro
                  </span>
                ) : null}
              </Link>
            </li>
            <li>
              <Link
                to="/settings/billing"
                className={navItemClassName}
                onClick={onNavigate}
              >
                <CreditCardIcon aria-hidden />
                <span className="flex-1">Billing</span>
                {plan ? <PlanPill tier={plan.tier} /> : null}
              </Link>
            </li>
          </ul>
        </section>

        <section aria-labelledby="settings-nav-collections">
          <NavGroupLabel id="settings-nav-collections">
            Collections
          </NavGroupLabel>
          <ul className="flex flex-col gap-0.5">
            {collections.map((collection) => {
              const count = routeCounts.get(collection.id) ?? 0;

              return (
                <li key={collection.id}>
                  <Link
                    to="/settings/collections/$collectionId"
                    params={{ collectionId: collection.id }}
                    className={navItemClassName}
                    onClick={onNavigate}
                  >
                    <GalleryVerticalEndIcon aria-hidden />
                    <span className="min-w-0 flex-1 truncate">
                      {collection.name}
                    </span>
                    {notificationsEnabled ? (
                      <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                        {count} {count === 1 ? 'route' : 'routes'}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </nav>

      <div className="border-t border-sidebar-border p-2">
        <AccountMenu onNavigate={onNavigate} />
      </div>
    </div>
  );
}

function AccountMenu({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useRouteContext({ from: '/_protected' });
  const { data: plan } = useQuery(planQueryOptions());
  const setDevPlan = useSetDevPlan();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const isFree = plan?.tier === 'free';

  function goTo(to: '/settings/general' | '/settings/billing') {
    onNavigate?.();
    void navigate({ to });
  }

  function handleToggleDevPlan() {
    const nextTier = plan?.tier === 'free' ? 'pro' : 'free';
    setDevPlan.mutate(nextTier, {
      onSuccess: () =>
        toast.success(
          `Switched to ${nextTier === 'pro' ? 'Pro' : 'Free'} plan`,
        ),
      onError: () => toast.error('Failed to switch plan'),
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="h-10 w-full justify-start gap-2.5 px-2 hover:bg-sidebar-accent data-popup-open:bg-sidebar-accent"
          />
        }
      >
        <Avatar className="size-7">
          <AvatarImage src={getUserAvatarUrl(user)} alt="" />
          <AvatarFallback>--</AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1 truncate text-left text-sm font-medium">
          {user.name}
        </span>
        <ChevronsUpDownIcon
          className="size-4 text-muted-foreground"
          aria-hidden
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-(--anchor-width) min-w-56"
      >
        <div className="flex flex-col gap-0.5 px-2 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-medium">{user.name}</span>
            {plan ? <PlanPill tier={plan.tier} /> : null}
          </div>
          <span className="truncate text-xs text-muted-foreground">
            {user.email}
          </span>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => goTo('/settings/general')}>
            <div className="flex w-full items-center justify-between gap-2">
              <MenuActionItem icon={UserIcon} label="General" />
              {pathname === '/settings/general' ? (
                <CheckIcon className="text-muted-foreground" aria-hidden />
              ) : null}
            </div>
          </DropdownMenuItem>
          {isFree ? (
            <DropdownMenuItem onClick={() => goTo('/settings/billing')}>
              <MenuActionItem icon={SparklesIcon} label="Upgrade to Pro" />
            </DropdownMenuItem>
          ) : null}
          {isDev() && plan && !plan.polarConfigured ? (
            <DropdownMenuItem
              disabled={setDevPlan.isPending}
              onClick={handleToggleDevPlan}
            >
              <MenuActionItem
                icon={SparklesIcon}
                label={`Switch to ${isFree ? 'Pro' : 'Free'} (dev)`}
              />
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => void signOut()}
          >
            <MenuActionItem
              variant="destructive"
              icon={LogOutIcon}
              label="Log out"
            />
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
