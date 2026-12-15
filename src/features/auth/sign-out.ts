import { toast } from 'sonner';

import { authClient } from '@/features/auth/client';

const SIGN_OUT_TIMEOUT_MS = 10_000;

let inFlightSignOut: Promise<boolean> | null = null;

export function signOut(): Promise<boolean> {
  if (inFlightSignOut) {
    return inFlightSignOut;
  }

  inFlightSignOut = (async () => {
    try {
      const { error } = await authClient.signOut({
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
    // Full navigation clears in-memory query caches and replaces the protected history entry.
    window.location.replace('/');
    return true;
  })().finally(() => {
    inFlightSignOut = null;
  });

  return inFlightSignOut;
}
