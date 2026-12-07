import { Outlet, createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';

import { requireSession } from '@/features/auth/require-session';

/**
 * Public routes render on the server (the router default). Everything under
 * this pathless layout uses `ssr: 'data-only'`: `beforeLoad` and loaders still
 * run on the server, so the session check and its redirect to `/login` happen
 * as an HTTP response, but components render on the client only. Child routes
 * inherit this setting, so new app routes need no extra setup.
 */
export const Route = createFileRoute('/_protected')({
  ssr: 'data-only',
  beforeLoad: async ({ location }) => {
    const session = await requireSession(location.href);

    return { user: session.user };
  },
  component: ProtectedLayout,
});

function ProtectedLayout() {
  // Back-forward cache can restore a protected page after sign-out without
  // re-running beforeLoad. Reloading forces a fresh session check.
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        window.location.reload();
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  return <Outlet />;
}
