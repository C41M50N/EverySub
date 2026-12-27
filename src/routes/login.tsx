import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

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
import type { OAuthLoginPromptDetails } from '@/features/mcp/oauth';
import { getOAuthLoginPrompt } from '@/features/mcp/oauth-api';
import { getRawLocationSearch } from '@/features/mcp/oauth-search';
import { hasOAuthPromptParams } from '@/features/mcp/oauth-utils';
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
  beforeLoad: async ({ search }) => {
    const rawSearch = getRawLocationSearch();
    const [session, oauthPrompt] = await Promise.all([
      getSession(),
      hasOAuthPromptParams(rawSearch)
        ? getOAuthLoginPrompt({ data: { search: rawSearch } })
        : Promise.resolve<OAuthLoginPromptDetails>({ status: 'none' }),
    ]);

    // Signed OAuth prompts (e.g. prompt=login or max_age=0) must stay on /login
    // so re-authentication resumes the MCP client authorization flow.
    if (session && oauthPrompt.status !== 'valid') {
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
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Strip expired OAuth params from the URL so oauthProviderClient doesn't
  // attach a stale `oauth_query` and block a regular sign-in attempt.
  useEffect(() => {
    if (oauthPrompt.status === 'expired' && window.location.search) {
      window.history.replaceState(null, '', '/login');
    }
  }, [oauthPrompt.status]);

  const handleGoogleSignIn = async () => {
    setIsPending(true);
    setErrorMessage(null);

    if (oauthPrompt.status === 'expired' && window.location.search) {
      window.history.replaceState(null, '', '/login');
    }

    const callbackURL = getSafeRedirect(search.redirect);
    const errorCallbackURL =
      oauthPrompt.status === 'valid'
        ? `/login?${oauthPrompt.signedOAuthQuery}`
        : callbackURL === FALLBACK_REDIRECT
          ? '/login'
          : `/login?${new URLSearchParams({ redirect: callbackURL })}`;

    // On success the browser leaves for Google, so the button stays pending.
    // Every failure path must release it.
    try {
      const { error } = await authClient.signIn.social(
        {
          provider: 'google',
          callbackURL,
          errorCallbackURL,
          additionalParams:
            oauthPrompt.status === 'valid' && oauthPrompt.forceAccountPrompt
              ? { prompt: 'select_account' }
              : undefined,
        },
        oauthPrompt.status === 'valid'
          ? {
              onRequest: (context) => {
                // Inject the server-verified signed query explicitly in case
                // client navigation altered `window.location.search`.
                if (typeof context.body === 'string') {
                  try {
                    const parsed = JSON.parse(context.body) as Record<
                      string,
                      unknown
                    >;
                    context.body = JSON.stringify({
                      ...parsed,
                      oauth_query: oauthPrompt.signedOAuthQuery,
                    });
                  } catch {}
                } else if (
                  context.body &&
                  typeof context.body === 'object' &&
                  !Array.isArray(context.body)
                ) {
                  context.body = {
                    ...(context.body as Record<string, unknown>),
                    oauth_query: oauthPrompt.signedOAuthQuery,
                  };
                }
              },
            }
          : undefined,
      );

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
                {oauthPrompt.status === 'valid'
                  ? 'Sign in to connect.'
                  : 'Welcome back.'}
              </h1>
              <p className="text-[17px]/6.5 text-ink-muted">
                {oauthPrompt.status === 'valid'
                  ? oauthPrompt.clientName
                    ? `Sign in to EverySub to review access for ${oauthPrompt.clientName}.`
                    : 'Sign in to EverySub to review access for your MCP client.'
                  : 'Sign in to see what’s renewing next and what it all adds up to.'}
              </p>
            </div>
            <div className="flex flex-col gap-4">
              {oauthPrompt.status === 'expired' ? (
                <p
                  role="status"
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm/5.25 text-amber-950"
                >
                  This connection link expired. Start the connection again from
                  your MCP client, or continue below to sign in to EverySub.
                </p>
              ) : null}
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
                  {oauthPrompt.status === 'valid'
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
