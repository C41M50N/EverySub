import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardHeader } from '@/components/ui/card';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { SubscriptionIcon } from '@/features/subscriptions/components/subscription-icon';
import {
  buildUpcomingWindow,
  findNextInvoice,
  formatCurrencyFromCents,
  sumEffectiveMonthlyCents,
  sumEffectiveYearlyCents,
  type UpcomingWindow,
} from '@/features/subscriptions/cost';
import { formatInvoiceDistance } from '@/features/subscriptions/format';
import type { SubscriptionRecord } from '@/features/subscriptions/queries';

const DUE_WINDOW_DAYS = 30;
const STACK_LIMIT = 4;
const TOOLTIP_LIMIT = 10;

const LABEL_CLASS =
  'text-xs font-semibold uppercase tracking-widest text-muted-foreground';

type CostMetricsProps = {
  items: SubscriptionRecord[];
  selectedItems: SubscriptionRecord[];
};

export function CostMetrics({ items, selectedItems }: CostMetricsProps) {
  const isSelection = selectedItems.length > 0;
  const costItems = isSelection ? selectedItems : items;

  const monthlyCents = sumEffectiveMonthlyCents(costItems);
  const yearlyCents = sumEffectiveYearlyCents(costItems);
  // Schedule cards intentionally ignore row selection; only effective cost narrows to selectedItems.
  const nextInvoice = findNextInvoice(items);
  const [now] = useState(() => new Date());
  const upcoming = buildUpcomingWindow(items, now, DUE_WINDOW_DAYS);

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Card size="sm">
        <CardHeader className="gap-0.5">
          <span className={LABEL_CLASS}>Effective cost</span>
          {/* Omit CardAction when idle so CardHeader doesn't reserve a second column. */}
          {isSelection ? (
            <CardAction>
              <Badge variant="secondary" className="tabular-nums">
                {selectedItems.length} selected
              </Badge>
            </CardAction>
          ) : null}
          <span className="font-heading text-3xl font-semibold tracking-tight tabular-nums">
            {formatCurrencyFromCents(monthlyCents)}
            <span className="ml-0.5 text-base font-normal text-muted-foreground">
              /mo
            </span>
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatCurrencyFromCents(yearlyCents)} per year
          </span>
        </CardHeader>
      </Card>

      <Card size="sm">
        <CardHeader className="gap-2">
          <span className={LABEL_CLASS}>Next payment</span>
          <div className="flex items-center gap-3">
            {nextInvoice ? (
              <SubscriptionIcon
                domain={nextInvoice.iconRef}
                name={nextInvoice.name}
                size="lg"
              />
            ) : null}
            <div className="min-w-0">
              <div className="font-heading text-2xl font-semibold tracking-tight tabular-nums">
                {nextInvoice
                  ? formatCurrencyFromCents(nextInvoice.costAmount)
                  : '—'}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {nextInvoice
                  ? `${nextInvoice.name} · ${formatInvoiceDistance(nextInvoice.nextInvoiceDate)}`
                  : 'Nothing scheduled'}
              </div>
            </div>
          </div>
        </CardHeader>
      </Card>

      <Card size="sm">
        <CardHeader className="gap-2">
          <span className={LABEL_CLASS}>Due in {DUE_WINDOW_DAYS} days</span>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-heading text-2xl font-semibold tracking-tight tabular-nums">
                {formatCurrencyFromCents(upcoming.totalCents)}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {dueCaption(upcoming)}
              </div>
            </div>
            <UpcomingIconStack window={upcoming} />
          </div>
        </CardHeader>
      </Card>
    </div>
  );
}

function dueCaption(window: UpcomingWindow<SubscriptionRecord>): string {
  if (window.invoiceCount === 0) {
    return 'Nothing due';
  }

  const payments = `${window.invoiceCount} ${window.invoiceCount === 1 ? 'payment' : 'payments'}`;

  return window.invoiceCount === window.charges.length
    ? payments
    : `${payments} across ${window.charges.length} subscriptions`;
}

function UpcomingIconStack({
  window,
}: {
  window: UpcomingWindow<SubscriptionRecord>;
}) {
  const { charges } = window;

  if (charges.length === 0) {
    return null;
  }

  const visible = charges.slice(0, STACK_LIMIT);
  const overflow = charges.length - visible.length;
  const listed = charges.slice(0, TOOLTIP_LIMIT);
  const unlisted = charges.length - listed.length;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            className="flex w-fit shrink-0 items-center"
            aria-label={`Billing in the next ${DUE_WINDOW_DAYS} days: ${charges.map((charge) => charge.item.name).join(', ')}`}
          />
        }
      >
        {visible.map((charge) => (
          // The card-coloured padding reads as a gap between overlapping marks;
          // SubscriptionIcon's own ring is inset and so cannot separate them.
          <span
            key={charge.item.id}
            className="-ml-2 rounded-[9px] bg-card p-0.5 first:ml-0"
          >
            <SubscriptionIcon
              domain={charge.item.iconRef}
              name={charge.item.name}
              size="md"
            />
          </span>
        ))}
        {overflow > 0 ? (
          <span className="-ml-2 rounded-[9px] bg-card p-0.5">
            <span className="flex size-8 items-center justify-center rounded-md bg-muted text-xs font-medium text-muted-foreground tabular-nums ring-1 ring-inset ring-border">
              +{overflow}
            </span>
          </span>
        ) : null}
      </TooltipTrigger>
      <TooltipContent className="max-w-72">
        <ul className="flex flex-col gap-0.5">
          {listed.map((charge) => (
            <li
              key={charge.item.id}
              className="flex items-baseline justify-between gap-4"
            >
              <span className="truncate">{charge.item.name}</span>
              <span className="shrink-0 tabular-nums opacity-75">
                {formatCurrencyFromCents(charge.totalCents)}
                {charge.occurrences > 1 ? ` (${charge.occurrences}×)` : ''}
              </span>
            </li>
          ))}
          {unlisted > 0 ? (
            <li className="opacity-75">and {unlisted} more</li>
          ) : null}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}
