import { toast } from 'sonner';

import { authClient } from '@/features/auth/client';

const SIGN_OUT_TIMEOUT_MS = 10_000;

let inFlightSignOut: Promise<boolean> | null = null;

/**
 * Ends the Better Auth session within a bounded timeout and replaces the
 * current history entry with `/` so no in-memory query cache or protected
 * history entry lingers after sign-out.
 */
export function signOut(): Promise<boolean> {
  if (inFlightSignOut) {
    return inFlightSignOut;
  }

  inFlightSignOut = (async () => {
    try {
      const { error } = await authClient.signOut({
        // Unlike a connect-only timeout, AbortSignal.timeout covers reading the response too.
        fetchOptions: { signal: AbortSignal.timeout(SIGN_OUT_TIMEOUT_MS) },
      });

      if (error) {
        toast.error('Couldn’t log out. Try again.');
        return false;
      }
    } catch {
      toast.error('Couldn’t log out. Try again.');
      return false;
    }

    // If the browser restores this document from bfcache on Back, force a fresh
    // load so the server session check runs again.
    window.addEventListener(
      'pageshow',
      ({ persisted }) => {
        if (persisted) {
          window.location.reload();
        }
      },
      { once: true },
    );
    window.location.replace('/');
    return true;
  })().finally(() => {
    inFlightSignOut = null;
  });

  return inFlightSignOut;
}
