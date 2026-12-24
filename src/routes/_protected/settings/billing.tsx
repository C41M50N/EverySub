import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { format } from 'date-fns';
import {
  CheckIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  SparklesIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  useCreateCheckoutSession,
  useCreatePortalSession,
  useSyncBillingState,
} from '@/features/billing/mutations';
import type { PolarProductKey } from '@/features/billing/polar';
import { billingSummaryQueryOptions } from '@/features/billing/queries';
import { PLAN_LIMITS, PLAN_PRICING } from '@/features/plans/config';
import { formatDocumentTitle } from '@/lib/document-title';

type BillingSearch = {
  checkout?: 'success';
};

export const Route = createFileRoute('/_protected/settings/billing')({
  validateSearch: (search): BillingSearch => ({
    checkout: search.checkout === 'success' ? 'success' : undefined,
  }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(billingSummaryQueryOptions()),
  head: () => ({
    meta: [{ title: formatDocumentTitle('Billing · EverySub') }],
  }),
  component: BillingSettingsPage,
});

const PRO_HIGHLIGHTS = [
  `Up to ${PLAN_LIMITS.pro.maxCollections} collections and ${PLAN_LIMITS.pro.maxSubscriptions} subscriptions`,
  'Renewal reminders and monthly overviews',
  'Email, Discord, and webhook delivery',
  `Up to ${PLAN_LIMITS.pro.smartImport.monthlySuccesses} smart imports a month`,
  'MCP server access (coming soon)',
];

function formatDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);

  return format(date, 'MMMM d, yyyy');
}

function BillingSettingsPage() {
  const { checkout } = Route.useSearch();
  const navigate = useNavigate({ from: '/settings/billing' });
  const { data } = useSuspenseQuery(billingSummaryQueryOptions());
  const createCheckout = useCreateCheckoutSession();
  const createPortal = useCreatePortalSession();
  const syncBilling = useSyncBillingState();
  const [pendingProduct, setPendingProduct] = useState<PolarProductKey | null>(
    null,
  );
  const [checkoutBanner, setCheckoutBanner] = useState<
    'syncing' | 'confirmed' | 'pending' | null
  >(() => (checkout === 'success' ? 'syncing' : null));
  const syncedCheckoutRef = useRef(false);

  useEffect(() => {
    if (checkout !== 'success' || syncedCheckoutRef.current) {
      return;
    }

    syncedCheckoutRef.current = true;
    void navigate({ search: {}, replace: true });

    syncBilling.mutate(undefined, {
      onSuccess: (summary) => {
        if (summary.plan === 'pro') {
          setCheckoutBanner('confirmed');
          toast.success('Welcome to EverySub Pro');
        } else {
          setCheckoutBanner('pending');
        }
      },
      onError: () => {
        setCheckoutBanner('pending');
      },
    });
  }, [checkout, navigate, syncBilling]);

  function handleCheckout(product: PolarProductKey) {
    setPendingProduct(product);
    createCheckout.mutate(product, {
      onSuccess: ({ url }) => {
        window.location.assign(url);
      },
      onError: (error) => {
        setPendingProduct(null);
        toast.error(error.message || 'Couldn’t start checkout. Try again.');
      },
    });
  }

  function handlePortal() {
    createPortal.mutate(undefined, {
      onSuccess: ({ url }) => {
        window.location.assign(url);
      },
      onError: (error) => {
        toast.error(
          error.message || 'Couldn’t open the billing portal. Try again.',
        );
      },
    });
  }

  function handleRefresh() {
    syncBilling.mutate(undefined, {
      onSuccess: (summary) => {
        if (summary.plan === 'pro' && checkoutBanner === 'pending') {
          setCheckoutBanner('confirmed');
        }
        toast.success('Billing status refreshed');
      },
      onError: (error) => {
        toast.error(
          error.message || 'Couldn’t refresh billing status. Try again.',
        );
      },
    });
  }

  const isPro = data.plan === 'pro';
  const subscription = data.subscription;
  const intervalLabel =
    subscription?.interval === 'year'
      ? `$${PLAN_PRICING.pro.annualPriceUsd}/year`
      : subscription?.interval === 'month'
        ? `$${PLAN_PRICING.pro.monthlyPriceUsd}/month`
        : null;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-heading text-2xl font-semibold">Billing</h1>
        <p className="text-sm text-muted-foreground">
          Manage your EverySub plan, invoices, and payment method. Billing and
          tax are handled by Polar.
        </p>
      </header>

      {checkoutBanner === 'syncing' ? (
        <Alert>
          <SparklesIcon />
          <AlertTitle>Confirming your upgrade</AlertTitle>
          <AlertDescription>
            Syncing your new Pro subscription from Polar…
          </AlertDescription>
        </Alert>
      ) : checkoutBanner === 'confirmed' ? (
        <Alert>
          <SparklesIcon />
          <AlertTitle>You’re on EverySub Pro</AlertTitle>
          <AlertDescription>
            Multiple collections, renewal reminders, monthly overviews, and up
            to {PLAN_LIMITS.pro.smartImport.monthlySuccesses} smart imports a
            month are now unlocked.
          </AlertDescription>
        </Alert>
      ) : checkoutBanner === 'pending' ? (
        <Alert>
          <SparklesIcon />
          <AlertTitle>Checkout completed</AlertTitle>
          <AlertDescription>
            Polar is still finalizing your subscription. It should appear in a
            moment—use Refresh status below if it hasn’t updated yet.
          </AlertDescription>
        </Alert>
      ) : null}

      {!data.polarConfigured && data.unavailableReason ? (
        <Alert>
          <AlertTitle>Billing isn’t connected in this environment</AlertTitle>
          <AlertDescription>{data.unavailableReason}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{isPro ? 'Pro' : 'Free'}</CardTitle>
            <Badge variant={isPro ? 'default' : 'secondary'}>
              {isPro ? 'Active' : 'Current plan'}
            </Badge>
            {data.polarEnvironment === 'sandbox' ? (
              <Badge variant="outline">Sandbox</Badge>
            ) : null}
          </div>
          <CardDescription>
            {isPro
              ? subscription
                ? subscription.cancelAtPeriodEnd &&
                  subscription.currentPeriodEnd
                  ? `${intervalLabel ? `${intervalLabel} · ` : ''}Ends on ${formatDate(subscription.currentPeriodEnd)}. Your data stays intact after downgrading.`
                  : subscription.currentPeriodEnd
                    ? `${intervalLabel ? `${intervalLabel} · ` : ''}Renews on ${formatDate(subscription.currentPeriodEnd)}.`
                    : `${intervalLabel ?? 'Active Pro subscription'}.`
                : 'Pro access is active on your account.'
              : `Includes ${PLAN_LIMITS.free.maxCollections} collection, up to ${PLAN_LIMITS.free.maxSubscriptionsPerCollection} subscriptions, JSON and CSV export, and ${PLAN_LIMITS.free.smartImport.lifetimeSuccesses} starter smart imports.`}
          </CardDescription>
          {data.polarConfigured ? (
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                disabled={syncBilling.isPending}
                onClick={handleRefresh}
              >
                <RefreshCwIcon
                  data-icon="inline-start"
                  className={syncBilling.isPending ? 'animate-spin' : undefined}
                />
                Refresh status
              </Button>
            </CardAction>
          ) : null}
        </CardHeader>
        {data.hasPortal ? (
          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t">
            <p className="text-sm text-muted-foreground">
              Switch between monthly and annual, update your card, view
              receipts, or cancel anytime.
            </p>
            <Button
              variant="outline"
              disabled={createPortal.isPending}
              onClick={handlePortal}
            >
              {createPortal.isPending ? 'Opening…' : 'Manage billing'}
              <ExternalLinkIcon data-icon="inline-end" />
            </Button>
          </CardFooter>
        ) : null}
      </Card>

      {!isPro ? (
        <section
          className="flex flex-col gap-4"
          aria-labelledby="upgrade-heading"
        >
          <div>
            <h2
              id="upgrade-heading"
              className="font-heading text-lg font-semibold"
            >
              Upgrade to Pro
            </h2>
            <p className="text-sm text-muted-foreground">
              Downgrading never deletes or locks your data. Extra collections
              stay readable and exportable, and notifications pause intact.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Pro Monthly</CardTitle>
                <CardDescription>Billed every month.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tracking-tight">
                    ${PLAN_PRICING.pro.monthlyPriceUsd}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    per month
                  </span>
                </p>
                <Button
                  disabled={!data.polarConfigured || createCheckout.isPending}
                  onClick={() => handleCheckout('pro_monthly')}
                >
                  {pendingProduct === 'pro_monthly'
                    ? 'Redirecting…'
                    : 'Upgrade monthly'}
                </Button>
              </CardContent>
            </Card>

            <Card className="border-primary/40">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Pro Annual</CardTitle>
                  <Badge variant="secondary">
                    Save {PLAN_PRICING.pro.annualDiscountPercent}%
                  </Badge>
                </div>
                <CardDescription>
                  Three months free compared to monthly.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tracking-tight">
                    ${PLAN_PRICING.pro.annualPriceUsd}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    per year
                  </span>
                </p>
                <Button
                  disabled={!data.polarConfigured || createCheckout.isPending}
                  onClick={() => handleCheckout('pro_annual')}
                >
                  {pendingProduct === 'pro_annual'
                    ? 'Redirecting…'
                    : 'Upgrade annually'}
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                What’s included in Pro
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2 text-sm text-muted-foreground">
                {PRO_HIGHLIGHTS.map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <CheckIcon
                      className="size-4 shrink-0 text-primary"
                      aria-hidden
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
