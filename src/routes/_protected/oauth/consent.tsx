import { Link, createFileRoute, useRouteContext } from '@tanstack/react-router';
import {
  AlertCircleIcon,
  CheckIcon,
  ExternalLinkIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TerminalIcon,
} from 'lucide-react';
import { useState } from 'react';

import { DevEnvironmentBadge } from '@/components/dev-environment-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { getUserAvatarUrl } from '@/features/auth/avatar';
import { authClient } from '@/features/auth/client';
import { Wordmark } from '@/features/landing/components/wordmark';
import { getOAuthConsent } from '@/features/mcp/oauth-api';
import { PLAN_PRICING } from '@/features/plans/config';
import { formatDocumentTitle } from '@/lib/document-title';

export const Route = createFileRoute('/_protected/oauth/consent')({
  loader: ({ location }) =>
    getOAuthConsent({ data: { search: location.searchStr } }),
  head: () => ({
    meta: [{ title: formatDocumentTitle('Authorize MCP client · EverySub') }],
  }),
  component: OAuthConsentPage,
});

function OAuthConsentPage() {
  const { user } = useRouteContext({ from: '/_protected' });
  const consent = Route.useLoaderData();
  const [pendingAction, setPendingAction] = useState<'allow' | 'deny' | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function submitDecision(accept: boolean) {
    setPendingAction(accept ? 'allow' : 'deny');
    setErrorMessage(null);

    try {
      const { data, error } = await authClient.oauth2.consent({ accept });

      if (error || !data?.url) {
        setPendingAction(null);
        setErrorMessage(
          error?.message ||
            'Could not complete authorization. Start the connection again from your MCP client.',
        );
        return;
      }

      window.location.assign(data.url);
    } catch {
      setPendingAction(null);
      setErrorMessage(
        'Could not complete authorization. Start the connection again from your MCP client.',
      );
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex h-16 shrink-0 items-center justify-between border-b px-5 sm:px-8">
        <div className="flex items-center gap-2">
          <Link
            to="/dashboard"
            className="flex rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Wordmark />
          </Link>
          <DevEnvironmentBadge />
        </div>
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Avatar className="size-7">
            <AvatarImage src={getUserAvatarUrl(user)} alt="" />
            <AvatarFallback>--</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-52 truncate sm:inline">
            {user.email}
          </span>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          {consent.status === 'invalid' ? (
            <Card>
              <CardHeader>
                <div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
                  <AlertCircleIcon className="size-5" aria-hidden />
                </div>
                <CardTitle>Authorization link expired</CardTitle>
                <CardDescription className="text-pretty">
                  {consent.reason}
                </CardDescription>
              </CardHeader>
              <CardFooter>
                <Button
                  nativeButton={false}
                  render={<Link to="/dashboard" />}
                  className="w-full"
                >
                  Back to EverySub
                </Button>
              </CardFooter>
            </Card>
          ) : !consent.mcpEnabled ? (
            <Card>
              <CardHeader>
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <SparklesIcon className="size-5" aria-hidden />
                  </span>
                  <Badge>Pro</Badge>
                </div>
                <CardTitle className="text-pretty">
                  Upgrade to Pro to connect {consent.client.name}
                </CardTitle>
                <CardDescription className="text-pretty">
                  MCP server access is included with EverySub Pro ($
                  {PLAN_PRICING.pro.monthlyPriceUsd}/month or $
                  {PLAN_PRICING.pro.annualPriceUsd}/year). Once you upgrade,
                  start the connection again from {consent.client.name}.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {errorMessage ? (
                  <Alert variant="destructive">
                    <AlertCircleIcon />
                    <AlertTitle>Something went wrong</AlertTitle>
                    <AlertDescription>{errorMessage}</AlertDescription>
                  </Alert>
                ) : null}
                <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-sm">
                  <Avatar className="size-8">
                    <AvatarImage src={getUserAvatarUrl(user)} alt="" />
                    <AvatarFallback>--</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{user.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>
              </CardContent>
              <CardFooter className="flex flex-col gap-2 sm:flex-row-reverse">
                <Button
                  nativeButton={false}
                  render={<Link to="/settings/billing" />}
                  className="w-full sm:flex-1"
                >
                  Upgrade to Pro
                </Button>
                <Button
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={pendingAction !== null}
                  onClick={() => void submitDecision(false)}
                >
                  {pendingAction === 'deny' ? (
                    <Spinner data-icon="inline-start" />
                  ) : null}
                  Cancel
                </Button>
              </CardFooter>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <div className="mb-2 flex items-center gap-2.5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <TerminalIcon className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <CardTitle className="truncate">
                      Connect {consent.client.name}
                    </CardTitle>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {consent.client.uri ? (
                        <a
                          href={consent.client.uri}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"
                        >
                          {new URL(consent.client.uri).host}
                          <ExternalLinkIcon className="size-3" aria-hidden />
                        </a>
                      ) : consent.client.redirectTarget ? (
                        <span>
                          Redirects to {consent.client.redirectTarget}
                        </span>
                      ) : null}
                      {consent.client.isLoopbackRedirect ? (
                        <Badge
                          variant="secondary"
                          className="h-4.5 px-1.5 text-[10px]"
                        >
                          Local client
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </div>
                <CardDescription className="text-pretty">
                  {consent.client.name} is asking for access to your EverySub
                  account via MCP.
                </CardDescription>
              </CardHeader>

              <CardContent className="flex flex-col gap-4">
                <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-sm">
                  <Avatar className="size-8">
                    <AvatarImage src={getUserAvatarUrl(user)} alt="" />
                    <AvatarFallback>--</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{user.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>

                {consent.scopes.length > 0 ? (
                  <div className="flex flex-col gap-2.5">
                    <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      Permissions requested
                    </h2>
                    <ul className="flex flex-col gap-2.5">
                      {consent.scopes.map((scope) => (
                        <li
                          key={scope.key}
                          className="flex items-start gap-2.5 text-sm"
                        >
                          <CheckIcon
                            className="mt-0.5 size-4 shrink-0 text-primary"
                            aria-hidden
                          />
                          <div className="min-w-0">
                            <p className="font-medium">{scope.label}</p>
                            <p className="text-xs text-pretty text-muted-foreground">
                              {scope.description}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="flex items-start gap-2.5 rounded-lg border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                  <ShieldCheckIcon
                    className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden
                  />
                  <p className="text-pretty">
                    EverySub tracks expected charges only and never connects to
                    your bank. You can disconnect {consent.client.name} anytime
                    in Settings.
                  </p>
                </div>

                {errorMessage ? (
                  <Alert variant="destructive">
                    <AlertCircleIcon />
                    <AlertTitle>Authorization failed</AlertTitle>
                    <AlertDescription>{errorMessage}</AlertDescription>
                  </Alert>
                ) : null}
              </CardContent>

              <CardFooter className="flex flex-col gap-2 sm:flex-row-reverse">
                <Button
                  className="w-full sm:flex-1"
                  disabled={pendingAction !== null}
                  onClick={() => void submitDecision(true)}
                >
                  {pendingAction === 'allow' ? (
                    <Spinner data-icon="inline-start" />
                  ) : null}
                  Allow access
                </Button>
                <Button
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={pendingAction !== null}
                  onClick={() => void submitDecision(false)}
                >
                  {pendingAction === 'deny' ? (
                    <Spinner data-icon="inline-start" />
                  ) : null}
                  Deny
                </Button>
              </CardFooter>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
