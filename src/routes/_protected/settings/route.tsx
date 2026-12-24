import {
  Link,
  Outlet,
  createFileRoute,
  useCanGoBack,
  useRouter,
} from '@tanstack/react-router';
import { ArrowLeftIcon } from 'lucide-react';

import { DevEnvironmentBadge } from '@/components/dev-environment-badge';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/_protected/settings')({
  component: SettingsLayout,
});

function SettingsLayout() {
  const router = useRouter();
  const canGoBack = useCanGoBack();

  return (
    <div className="min-h-svh bg-background">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-3">
            {canGoBack ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.history.back()}
              >
                <ArrowLeftIcon data-icon="inline-start" />
                Back
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                nativeButton={false}
                render={<Link to="/dashboard" />}
              >
                <ArrowLeftIcon data-icon="inline-start" />
                Back to EverySub
              </Button>
            )}
            <span className="text-sm text-muted-foreground">
              Account settings
            </span>
            <DevEnvironmentBadge />
          </div>
          <nav
            aria-label="Account settings"
            className="flex items-center gap-1"
          >
            <Link to="/settings/notifications">
              {({ isActive }) => (
                <Button
                  variant={isActive ? 'secondary' : 'ghost'}
                  size="sm"
                  nativeButton={false}
                  render={<span />}
                >
                  Notifications
                </Button>
              )}
            </Link>
            <Link to="/settings/billing">
              {({ isActive }) => (
                <Button
                  variant={isActive ? 'secondary' : 'ghost'}
                  size="sm"
                  nativeButton={false}
                  render={<span />}
                >
                  Billing
                </Button>
              )}
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}
