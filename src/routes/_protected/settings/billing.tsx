import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { format } from 'date-fns';
import {
  CheckIcon,
  ExternalLinkIcon,
  LockIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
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
import {
  buildBillingUsageMeters,
  type BillingUsageMeter,
} from '@/features/billing/usage';
import { PLAN_LIMITS, PLAN_PRICING } from '@/features/plans/config';
import {
  SettingsPage,
  SettingsPageHeader,
} from '@/features/settings/components/settings-page';
import { formatDocumentTitle } from '@/lib/document-title';
import { cn } from '@/lib/utils';

type BillingSearch = {
  checkout?: 'success';
  portal?: 'return';
};

export const Route = createFileRoute('/_protected/settings/billing')({
  validateSearch: (search): BillingSearch => ({
    checkout: search.checkout === 'success' ? 'success' : undefined,
    portal: search.portal === 'return' ? 'return' : undefined,
  }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(billingSummaryQueryOptions()),
  head: () => ({
    meta: [{ title: formatDocumentTitle('Billing · EverySub') }],
  }),
  component: BillingSettingsPage,
});

const PRO_HIGHLIGHTS = [
  `Up to ${PLAN_LIMITS.pro.maxCollections} collections`,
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
  const { checkout, portal } = Route.useSearch();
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
  const syncedPortalRef = useRef(false);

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

  useEffect(() => {
    if (portal !== 'return' || syncedPortalRef.current) {
      return;
    }

    syncedPortalRef.current = true;
    void navigate({ search: {}, replace: true });
    syncBilling.mutate(undefined);
  }, [portal, navigate, syncBilling]);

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

  const isSandbox = data.polarEnvironment === 'sandbox';
  const periodLine = subscription
    ? subscription.cancelAtPeriodEnd && subscription.currentPeriodEnd
      ? `Ends on ${formatDate(subscription.currentPeriodEnd)}. Your data stays intact after downgrading.`
      : subscription.currentPeriodEnd
        ? `Renews on ${formatDate(subscription.currentPeriodEnd)}.`
        : null
    : 'Pro access is active on your account.';

  return (
    <SettingsPage className="max-w-[1056px]">
      <SettingsPageHeader
        eyebrow="Account"
        title="Billing"
        description="Manage your EverySub plan, receipts, and payment method."
      />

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
          <AlertDescription className="flex flex-col items-start gap-2.5">
            <span>
              Polar is still finalizing your subscription. It should appear in a
              moment.
            </span>
            {data.polarConfigured ? (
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
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {!data.polarConfigured && data.unavailableReason ? (
        <Alert>
          <AlertTitle>Billing isn’t connected in this environment</AlertTitle>
          <AlertDescription>{data.unavailableReason}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_344px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card size="sm" className="gap-0 pb-0">
            <CardHeader className="pb-(--card-spacing)">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="font-heading text-xl font-semibold">
                  {isPro ? 'Pro' : 'Free'}
                </CardTitle>
                {isPro ? (
                  <Badge className="bg-emerald-600/10 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400">
                    Active
                  </Badge>
                ) : (
                  <Badge variant="secondary">Current plan</Badge>
                )}
                {isSandbox ? <Badge variant="outline">Sandbox</Badge> : null}
              </div>
              <CardDescription className="max-w-md text-pretty">
                {isPro ? (
                  <>
                    {intervalLabel ? (
                      <span className="font-medium text-foreground tabular-nums">
                        {intervalLabel}
                      </span>
                    ) : null}
                    {intervalLabel && periodLine ? ' · ' : null}
                    {periodLine}
                  </>
                ) : (
                  `One collection, up to ${PLAN_LIMITS.free.maxSubscriptionsPerCollection} subscriptions per collection, JSON and CSV export, and ${PLAN_LIMITS.free.smartImport.lifetimeSuccesses} starter smart imports. No card required.`
                )}
              </CardDescription>
            </CardHeader>
            {isPro ? (
              <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/40 pb-(--card-spacing)">
                <p className="text-sm text-muted-foreground">
                  Switch between monthly and annual, update your card, view
                  receipts, or cancel anytime.
                </p>
                {data.hasPortal ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={createPortal.isPending}
                    onClick={handlePortal}
                  >
                    {createPortal.isPending ? 'Opening…' : 'Manage billing'}
                    <ExternalLinkIcon data-icon="inline-end" />
                  </Button>
                ) : null}
              </CardFooter>
            ) : (
              <CardFooter className="gap-2 border-t bg-muted/40 pb-(--card-spacing) text-xs text-muted-foreground">
                <LockIcon className="size-3.5" aria-hidden />
                Payments and tax are handled by Polar.
              </CardFooter>
            )}
          </Card>

          {!isPro ? (
            <section
              className="flex flex-col gap-4"
              aria-labelledby="upgrade-heading"
            >
              <div>
                <h2
                  id="upgrade-heading"
                  className="font-heading text-base font-semibold"
                >
                  Upgrade to Pro
                </h2>
                <p className="text-sm text-muted-foreground">
                  Unlock multiple collections, renewal reminders, monthly
                  overviews, and {PLAN_LIMITS.pro.smartImport.monthlySuccesses}{' '}
                  smart imports a month.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <PriceCard
                  title="Pro Monthly"
                  price={PLAN_PRICING.pro.monthlyPriceUsd}
                  unit="/ month"
                  note="Billed monthly. Cancel anytime."
                  cta={
                    pendingProduct === 'pro_monthly'
                      ? 'Redirecting…'
                      : 'Upgrade monthly'
                  }
                  disabled={!data.polarConfigured || createCheckout.isPending}
                  onSelect={() => handleCheckout('pro_monthly')}
                />
                <PriceCard
                  featured
                  title="Pro Annual"
                  price={PLAN_PRICING.pro.annualPriceUsd}
                  unit={`/ year · $${PLAN_PRICING.pro.annualPriceUsd / 12}/mo`}
                  note="Billed yearly. Three months free."
                  badge={`Save ${PLAN_PRICING.pro.annualDiscountPercent}%`}
                  cta={
                    pendingProduct === 'pro_annual'
                      ? 'Redirecting…'
                      : 'Upgrade annually'
                  }
                  disabled={!data.polarConfigured || createCheckout.isPending}
                  onSelect={() => handleCheckout('pro_annual')}
                />
              </div>

              <ReassuranceNote
                title="Your data is always yours"
                description="If you cancel Pro, nothing is deleted. Extra collections stay readable and exportable, and your notification setup is paused, not removed."
              />
            </section>
          ) : (
            <ReassuranceNote
              title="Payments and tax are handled by Polar"
              description="If you cancel, Pro stays active until the end of your billing period. Nothing is deleted: extra collections stay readable and exportable, and notifications pause intact."
            />
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-6">
          <UsageCard
            meters={buildBillingUsageMeters(data.limits, data.usage)}
            isPro={isPro}
          />
          <Card size="sm">
            <CardHeader>
              <CardTitle>
                {isPro ? 'Included in Pro' : 'What’s included in Pro'}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2 text-sm text-muted-foreground">
                {PRO_HIGHLIGHTS.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckIcon
                      className="mt-0.5 size-4 shrink-0 text-primary"
                      aria-hidden
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </aside>
      </div>
    </SettingsPage>
  );
}

function PriceCard({
  title,
  price,
  unit,
  note,
  badge,
  cta,
  featured = false,
  disabled,
  onSelect,
}: {
  title: string;
  price: number;
  unit: string;
  note: string;
  badge?: string;
  cta: string;
  featured?: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <Card
      size="sm"
      className={cn(
        featured && 'bg-primary/5 ring-2 ring-primary/60 dark:bg-primary/10',
      )}
    >
      <CardHeader>
        <CardTitle className="text-sm">{title}</CardTitle>
        {badge ? (
          <CardAction>
            <Badge>{badge}</Badge>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <div>
          <p className="flex items-baseline gap-1.5">
            <span className="text-3xl font-semibold tracking-tight tabular-nums">
              ${price}
            </span>
            <span className="text-sm text-muted-foreground">{unit}</span>
          </p>
          <p className="text-xs text-muted-foreground">{note}</p>
        </div>
        <Button
          className="mt-auto w-full"
          variant={featured ? 'default' : 'outline'}
          disabled={disabled}
          onClick={onSelect}
        >
          {cta}
        </Button>
      </CardContent>
    </Card>
  );
}

function ReassuranceNote({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-muted/40 px-4 py-3">
      <ShieldCheckIcon
        className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
        aria-hidden
      />
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm text-pretty text-muted-foreground">
          {description}
        </p>
      </div>
    </div>
  );
}

function UsageCard({
  meters,
  isPro,
}: {
  meters: BillingUsageMeter[];
  isPro: boolean;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Usage</CardTitle>
        <CardDescription>
          {isPro ? 'On the Pro plan' : 'On the Free plan'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-4">
          {meters.map((meter) => (
            <li key={meter.key} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{meter.label}</span>
                <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
                  {meter.statusLabel ? (
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                      {meter.statusLabel}
                    </span>
                  ) : null}
                  <span>
                    {meter.used.toLocaleString()} /{' '}
                    {meter.limit.toLocaleString()}
                  </span>
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={meter.label}
                aria-valuemin={0}
                aria-valuemax={meter.limit}
                aria-valuenow={Math.min(meter.used, meter.limit)}
                className="h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    'h-full rounded-full transition-[width]',
                    meter.atLimit ? 'bg-amber-600' : 'bg-primary',
                  )}
                  style={{
                    width: `${Math.max(meter.percent, meter.used > 0 ? 2 : 0)}%`,
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
