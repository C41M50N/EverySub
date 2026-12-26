import {
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router';
import { MenuIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { collectionsQueryOptions } from '@/features/collections/queries';
import { planQueryOptions } from '@/features/plans/queries';
import {
  SettingsBackLink,
  SettingsRail,
  useSettingsBackTarget,
} from '@/features/settings/components/settings-rail';
import {
  hasOpenSettingsOverlay,
  isEditableElement,
  shouldHandleSettingsEscape,
} from '@/features/settings/navigation';

const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

export const Route = createFileRoute('/_protected/settings')({
  beforeLoad: ({ location }) => {
    if (
      location.pathname === '/settings' ||
      location.pathname === '/settings/'
    ) {
      throw redirect({ to: '/settings/general', replace: true });
    }
  },
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(collectionsQueryOptions()),
      context.queryClient.ensureQueryData(planQueryOptions()),
    ]),
  component: SettingsLayout,
});

function SettingsLayout() {
  const navigate = useNavigate();
  const backTarget = useSettingsBackTarget();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);

    function handleMediaChange(event: MediaQueryListEvent) {
      if (event.matches) {
        setMobileNavOpen(false);
      }
    }

    mediaQuery.addEventListener('change', handleMediaChange);
    return () => mediaQuery.removeEventListener('change', handleMediaChange);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        !shouldHandleSettingsEscape({
          key: event.key,
          defaultPrevented: event.defaultPrevented,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          targetIsEditable: isEditableElement(event.target),
          hasOpenOverlay: hasOpenSettingsOverlay(),
        })
      ) {
        return;
      }

      event.preventDefault();

      if (backTarget) {
        void navigate({
          to: '/c/$collectionId/dashboard',
          params: { collectionId: backTarget.id },
        });
      } else {
        void navigate({ to: '/dashboard' });
      }
    }

    // Capture phase, so open overlays are still in the DOM when this runs and
    // Escape closes them instead of leaving settings.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [backTarget, navigate]);

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border md:block">
        <SettingsRail backTarget={backTarget} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Only the mobile nav belongs to the Sheet. Dialogs rendered inside a
            Sheet root count as nested and skip their backdrop. */}
        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <header className="sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur md:hidden">
            <SheetTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Open settings menu"
                />
              }
            >
              <MenuIcon />
            </SheetTrigger>
            <span className="text-sm font-medium">Settings</span>
            <SettingsBackLink
              backTarget={backTarget}
              className="ml-auto max-w-[60%] text-muted-foreground"
            />
          </header>

          <SheetContent
            side="left"
            className="w-72 gap-0 border-sidebar-border p-0"
          >
            <SheetTitle className="sr-only">Settings</SheetTitle>
            <SheetDescription className="sr-only">
              Account and collection settings
            </SheetDescription>
            <SettingsRail
              backTarget={backTarget}
              onNavigate={() => setMobileNavOpen(false)}
            />
          </SheetContent>
        </Sheet>

        <main className="flex-1 overflow-y-auto bg-background">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
