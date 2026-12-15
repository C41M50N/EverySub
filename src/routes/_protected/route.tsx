import { Outlet, createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';

import { requireSession } from '@/features/auth/require-session';

// Keep `ssr: 'data-only'` (not `false`) so `beforeLoad` still runs on the
// server and redirects unauthenticated requests at the HTTP layer.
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
