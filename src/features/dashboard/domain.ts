import { addMonths, format, startOfMonth } from 'date-fns';

import type { InvoiceItem, ProjectedInvoice, RecordedInvoice } from '@/features/invoices/domain';
import { toDateKey, toMonthKey } from '@/features/invoices/domain';
import { effectiveMonthlyCents, type CostInput } from '@/features/subscriptions/cost';

export const TREND_MONTHS_BEFORE = 6;
export const TREND_MONTHS_AFTER = 6;
export const UPCOMING_LIST_DAYS = 14;
export const RECENT_LIST_LIMIT = 8;
export const UNCATEGORIZED_LABEL = 'Uncategorized';

export type SpendTrendPoint = {
  monthKey: string;
  label: string;
  longLabel: string;
  recordedCents: number;
  projectedCents: number;
  status: 'past' | 'current' | 'future';
};

/**
 * Half-open `[startDate, endDate)` range through the current month, shared
 * across the trend chart, "Recorded this month", and recent activity.
 */
export function getRecordedTrendRange(now: Date = new Date()): {
  startDate: string;
  endDate: string;
} {
  const currentMonth = startOfMonth(now);

  return {
    startDate: toDateKey(addMonths(currentMonth, -TREND_MONTHS_BEFORE)),
    endDate: toDateKey(addMonths(currentMonth, 1)),
  };
}

function monthLabel(date: Date, isFirst: boolean): string {
  // January and the first bar carry a year so the axis stays anchored across
  // the year boundary the 13-month window always straddles.
  return isFirst || date.getMonth() === 0 ? format(date, 'MMM ’yy') : format(date, 'MMM');
}

/**
 * Recorded and projected spend in the current month don't double-count because
 * the invoice processor advances `nextInvoiceDate` past everything it records.
 */
export function buildSpendTrend(
  recorded: RecordedInvoice[],
  projected: ProjectedInvoice[],
  now: Date = new Date(),
): SpendTrendPoint[] {
  const currentMonth = startOfMonth(now);
  const currentKey = toMonthKey(currentMonth);
  const points: SpendTrendPoint[] = [];
  const indexByKey = new Map<string, number>();

  for (let offset = -TREND_MONTHS_BEFORE; offset <= TREND_MONTHS_AFTER; offset += 1) {
    const date = addMonths(currentMonth, offset);
    const monthKey = toMonthKey(date);

    indexByKey.set(monthKey, points.length);
    points.push({
      monthKey,
      label: monthLabel(date, points.length === 0),
      longLabel: format(date, 'MMMM yyyy'),
      recordedCents: 0,
      projectedCents: 0,
      status: offset < 0 ? 'past' : offset === 0 ? 'current' : 'future',
    });
  }

  for (const invoice of recorded) {
    const index = indexByKey.get(invoice.date.slice(0, 7));

    if (index !== undefined) {
      points[index].recordedCents += invoice.amount;
    }
  }

  for (const invoice of projected) {
    const monthKey = invoice.date.slice(0, 7);
    const index = indexByKey.get(monthKey);

    // Projections before the current month are stale schedules, not history;
    // the past is owned by recorded invoices alone.
    if (index !== undefined && monthKey >= currentKey) {
      points[index].projectedCents += invoice.amount;
    }
  }

  return points;
}

export type CategoryBreakdownInput = CostInput & {
  category: string | null;
};

export type CategoryShare = {
  category: string;
  monthlyCents: number;
  count: number;
  share: number;
};

export function buildCategoryBreakdown(subscriptions: CategoryBreakdownInput[]): CategoryShare[] {
  const byCategory = new Map<string, { monthlyCents: number; count: number }>();
  let totalCents = 0;

  for (const subscription of subscriptions) {
    const category = subscription.category ?? UNCATEGORIZED_LABEL;
    const monthlyCents = effectiveMonthlyCents(subscription);
    const entry = byCategory.get(category) ?? { monthlyCents: 0, count: 0 };

    entry.monthlyCents += monthlyCents;
    entry.count += 1;
    totalCents += monthlyCents;
    byCategory.set(category, entry);
  }

  return [...byCategory.entries()]
    .map(([category, entry]) => ({
      category,
      monthlyCents: entry.monthlyCents,
      count: entry.count,
      share: totalCents > 0 ? entry.monthlyCents / totalCents : 0,
    }))
    .sort((a, b) => b.monthlyCents - a.monthlyCents || a.category.localeCompare(b.category));
}

export function countCategories(subscriptions: { category: string | null }[]): number {
  return new Set(subscriptions.flatMap((subscription) => (subscription.category ? [subscription.category] : []))).size;
}

export function invoicesInCurrentMonth<T extends InvoiceItem>(invoices: T[], now: Date = new Date()): T[] {
  const monthKey = toMonthKey(now);

  return invoices.filter((invoice) => invoice.date.startsWith(monthKey));
}

export const CATEGORY_SLICE_CAP = 10;
export const CATEGORY_MIN_SHARE = 0.02;
export const OTHER_CATEGORY_LABEL = 'Other';

export type CategorySlice = CategoryShare &
  (
    | {
        kind: 'category';
        /** 1-based color slot; assigned by rank so the top category is always slot 1. */
        slot: number;
      }
    | {
        kind: 'other';
        folded: CategoryShare[];
      }
  );

export type FoldCategoryOptions = {
  maxSlices?: number;
  minShare?: number;
};

export function foldCategoryShares(
  entries: CategoryShare[],
  { maxSlices = CATEGORY_SLICE_CAP, minShare = CATEGORY_MIN_SHARE }: FoldCategoryOptions = {},
): CategorySlice[] {
  const totalCents = entries.reduce((sum, entry) => sum + entry.monthlyCents, 0);
  const isSliver = (entry: CategoryShare) => totalCents > 0 && entry.share < minShare;

  let kept = entries.filter((entry) => !isSliver(entry));
  let folded = entries.filter(isSliver);

  if (kept.length + (folded.length > 0 ? 1 : 0) > maxSlices) {
    const visible = Math.max(1, maxSlices - 1);
    folded = [...kept.slice(visible), ...folded];
    kept = kept.slice(0, visible);
  }

  const slices: CategorySlice[] = kept.map((entry, index) => ({ ...entry, kind: 'category', slot: index + 1 }));

  if (folded.length > 0) {
    const monthlyCents = folded.reduce((sum, entry) => sum + entry.monthlyCents, 0);

    slices.push({
      kind: 'other',
      category: OTHER_CATEGORY_LABEL,
      monthlyCents,
      count: folded.reduce((sum, entry) => sum + entry.count, 0),
      share: totalCents > 0 ? monthlyCents / totalCents : 0,
      folded,
    });
  }

  return slices;
}
