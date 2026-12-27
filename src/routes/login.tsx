import {
  Link,
  createFileRoute,
  redirect,
  useLocation,
} from '@tanstack/react-router';
import { useState } from 'react';

import { DevEnvironmentBadge } from '@/components/dev-environment-badge';
import { Spinner } from '@/components/ui/spinner';
import { authClient } from '@/features/auth/client';
import {
  FALLBACK_REDIRECT,
  getSafeRedirect,
} from '@/features/auth/safe-redirect';
import { getSession } from '@/features/auth/session';
import {
  ArrowLeftIcon,
  CheckIcon,
  GoogleIcon,
} from '@/features/landing/components/icons';
import { LoginShowcase } from '@/features/landing/components/login-showcase';
import { CompactFooter } from '@/features/landing/components/site-footer';
import { Wordmark } from '@/features/landing/components/wordmark';
import { focusRing, landingButtonVariants } from '@/features/landing/styles';
import { getOAuthLoginPrompt } from '@/features/mcp/oauth-api';
import { formatDocumentTitle } from '@/lib/document-title';
import { cn } from '@/lib/utils';

type LoginSearch = {
  redirect?: string;
  /** Set by Better Auth when the OAuth callback fails. */
  error?: string;
};

export const Route = createFileRoute('/login')({
  head: () => ({
    meta: [{ title: formatDocumentTitle('Sign in · EverySub') }],
  }),
  validateSearch: (search): LoginSearch => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  beforeLoad: async ({ location, search }) => {
    const [session, oauthPrompt] = await Promise.all([
      getSession(),
      location.searchStr.includes('sig=')
        ? getOAuthLoginPrompt({ data: { search: location.searchStr } })
        : Promise.resolve({ isOAuthPrompt: false, clientName: null }),
    ]);

    // Signed OAuth prompts (e.g. prompt=login or max_age=0) must stay on /login
    // so re-authentication resumes the MCP client authorization flow.
    if (session && !oauthPrompt.isOAuthPrompt) {
      throw redirect({
        href: getSafeRedirect(search.redirect),
      });
    }

    return { oauthPrompt };
  },
  component: Login,
});

const PROMISES = [
  'We only read your name and email from Google',
  'No bank connection, ever',
];

function Login() {
  const search = Route.useSearch();
  const { oauthPrompt } = Route.useRouteContext();
  const searchStr = useLocation({ select: (location) => location.searchStr });
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setIsPending(true);
    setErrorMessage(null);

    const callbackURL = getSafeRedirect(search.redirect);
    let errorCallbackURL: string;

    if (oauthPrompt.isOAuthPrompt && searchStr) {
      const errorParams = new URLSearchParams(searchStr);
      errorParams.delete('error');
      errorCallbackURL = `/login?${errorParams.toString()}`;
    } else {
      errorCallbackURL =
        callbackURL === FALLBACK_REDIRECT
          ? '/login'
          : `/login?${new URLSearchParams({ redirect: callbackURL })}`;
    }

    // On success the browser leaves for Google, so the button stays pending.
    // Every failure path must release it.
    try {
      const { error } = await authClient.signIn.social({
        provider: 'google',
        callbackURL,
        errorCallbackURL,
      });

      if (error) {
        setIsPending(false);
        setErrorMessage(error.message || 'Unable to sign in right now.');
      }
    } catch {
      setIsPending(false);
      setErrorMessage('Unable to sign in right now.');
    }
  };

  const displayedError =
    errorMessage ??
    (!isPending && search.error
      ? 'Sign-in didn’t finish. Please try again.'
      : null);

  return (
    <div className="flex min-h-dvh bg-white text-ink scheme-light lg:p-4">
      <div className="flex grow flex-col justify-between gap-12 px-5 py-4 sm:px-10 sm:py-6">
        <header className="flex h-10 shrink-0 items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <Link to="/" className={cn('flex rounded-md', focusRing)}>
              <Wordmark />
            </Link>
            <DevEnvironmentBadge />
          </div>
          <Link
            to="/"
            className={cn(
              'group flex items-center gap-1.5 rounded-sm text-sm/4.5 font-medium text-ink-soft transition-colors duration-150 ease-reveal hover:text-ink',
              focusRing,
            )}
          >
            <ArrowLeftIcon className="size-3.5 shrink-0 text-ink-muted transition-[translate] duration-150 ease-reveal motion-safe:group-hover:-translate-x-0.5 motion-safe:group-focus-visible:-translate-x-0.5" />
            Back to site
          </Link>
        </header>
        <main className="flex justify-center">
          <div className="flex w-full max-w-95 flex-col gap-10">
            <div className="flex flex-col gap-3.5">
              <h1 className="text-[44px]/12 tracking-[-0.045em] sm:text-[56px]/15">
                {oauthPrompt.isOAuthPrompt
                  ? 'Sign in to connect.'
                  : 'Welcome back.'}
              </h1>
              <p className="text-[17px]/6.5 text-ink-muted">
                {oauthPrompt.isOAuthPrompt
                  ? oauthPrompt.clientName
                    ? `Sign in to EverySub to review access for ${oauthPrompt.clientName}.`
                    : 'Sign in to EverySub to review access for your MCP client.'
                  : 'Sign in to see what’s renewing next and what it all adds up to.'}
              </p>
            </div>
            <div className="flex flex-col gap-4">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isPending}
                className={landingButtonVariants({
                  variant: 'secondary',
                  size: 'xl',
                  className:
                    'w-full gap-3 shadow-[0_1px_2px_#1018280D] disabled:pointer-events-none',
                })}
              >
                {isPending ? (
                  <Spinner className="size-5 text-ink-muted" />
                ) : (
                  <GoogleIcon className="size-5 shrink-0" />
                )}
                Continue with Google
              </button>
              {displayedError ? (
                <p role="alert" className="text-sm/5.25 text-[#B42318]">
                  {displayedError}
                </p>
              ) : (
                <p className="text-sm/5.25 text-ink-muted">
                  {oauthPrompt.isOAuthPrompt
                    ? 'You’ll confirm permissions on the next screen before anything connects.'
                    : 'New here? The same button creates your free account.'}
                </p>
              )}
            </div>
            <ul className="flex flex-col gap-3.5 border-t border-line-soft pt-7">
              {PROMISES.map((promise) => (
                <li
                  key={promise}
                  className="flex items-start gap-2.5 text-sm/5 font-medium text-ink-soft"
                >
                  <CheckIcon
                    strokeWidth={2.4}
                    className="mt-0.5 size-4 shrink-0 text-brand"
                  />
                  {promise}
                </li>
              ))}
            </ul>
          </div>
        </main>
        <CompactFooter />
      </div>
      <LoginShowcase className="hidden shrink-0 lg:flex lg:w-1/2 xl:w-170" />
    </div>
  );
}
