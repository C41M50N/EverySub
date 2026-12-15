import { addDays, addMonths, addWeeks, addYears, format, isBefore, parseISO, startOfDay, startOfMonth } from 'date-fns';

import type { SubscriptionCostFrequency } from '@/features/subscriptions/server';

const WEEKS_PER_YEAR = 52;
const MONTHS_PER_YEAR = 12;

export type CostInput = {
  costAmount: number; // in cents
  costFrequency: SubscriptionCostFrequency;
  nextInvoiceDate: string; // ISO date (yyyy-MM-dd)
};

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

export function formatCurrencyFromCents(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

/** Filters characters without reformatting so the caret stays put while typing. */
export function sanitizeCostInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, '');
  const [whole, ...fractions] = cleaned.split('.');

  if (fractions.length === 0) {
    return whole;
  }

  return `${whole}.${fractions.join('').slice(0, 2)}`;
}

export function parseCostToCents(value: string): number | null {
  const trimmed = value.trim();

  if (trimmed === '') {
    return null;
  }

  // Number() rejects trailing garbage that Number.parseFloat would accept.
  const amount = Number(trimmed);

  if (!Number.isFinite(amount) || amount < 0) {
    return null;
  }

  const cents = Math.round(amount * 100);

  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatCentsForInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function normalizeCostInput(value: string): string {
  const cents = parseCostToCents(value);

  return cents === null ? value : formatCentsForInput(cents);
}

const frequencyLabels: Record<SubscriptionCostFrequency, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
  biennially: 'Every 2 years',
};

const frequencyUnits: Record<SubscriptionCostFrequency, string> = {
  weekly: '/wk',
  monthly: '/mo',
  yearly: '/yr',
  biennially: '/2yr',
};

export function formatFrequency(frequency: SubscriptionCostFrequency): string {
  return frequencyLabels[frequency];
}

export function frequencyUnit(frequency: SubscriptionCostFrequency): string {
  return frequencyUnits[frequency];
}

export function effectiveMonthlyCents(input: CostInput): number {
  switch (input.costFrequency) {
    case 'weekly':
      return (input.costAmount * WEEKS_PER_YEAR) / MONTHS_PER_YEAR;
    case 'monthly':
      return input.costAmount;
    case 'yearly':
      return input.costAmount / MONTHS_PER_YEAR;
    case 'biennially':
      return input.costAmount / (MONTHS_PER_YEAR * 2);
  }
}

export function effectiveYearlyCents(input: CostInput): number {
  switch (input.costFrequency) {
    case 'weekly':
      return input.costAmount * WEEKS_PER_YEAR;
    case 'monthly':
      return input.costAmount * MONTHS_PER_YEAR;
    case 'yearly':
      return input.costAmount;
    case 'biennially':
      return input.costAmount / 2;
  }
}

export function sumEffectiveMonthlyCents(items: CostInput[]): number {
  return items.reduce((total, item) => total + effectiveMonthlyCents(item), 0);
}

export function sumEffectiveYearlyCents(items: CostInput[]): number {
  return items.reduce((total, item) => total + effectiveYearlyCents(item), 0);
}

/**
 * Compares stored `nextInvoiceDate` verbatim instead of rolling overdue dates
 * forward (unlike `buildUpcomingWindow`), so overdue charges surface here too.
 */
export function findNextInvoice<T extends CostInput>(items: T[]): T | null {
  let soonest: T | null = null;

  for (const item of items) {
    if (soonest === null) {
      soonest = item;
      continue;
    }

    if (item.nextInvoiceDate < soonest.nextInvoiceDate) {
      soonest = item;
    } else if (item.nextInvoiceDate === soonest.nextInvoiceDate && item.costAmount > soonest.costAmount) {
      soonest = item;
    }
  }

  return soonest;
}

function advance(date: Date, frequency: SubscriptionCostFrequency): Date {
  switch (frequency) {
    case 'weekly':
      return addWeeks(date, 1);
    case 'monthly':
      return addMonths(date, 1);
    case 'yearly':
      return addYears(date, 1);
    case 'biennially':
      return addYears(date, 2);
  }
}

export type UpcomingCharge<T extends CostInput> = {
  item: T;
  date: Date;
  occurrences: number;
  totalCents: number;
};

export type UpcomingWindow<T extends CostInput> = {
  totalCents: number;
  invoiceCount: number;
  charges: UpcomingCharge<T>[];
};

export function buildUpcomingWindow<T extends CostInput>(
  items: T[],
  from: Date = new Date(),
  days = 30,
): UpcomingWindow<T> {
  const windowStart = startOfDay(from);
  const windowEndExclusive = addDays(windowStart, days);

  const charges: UpcomingCharge<T>[] = [];
  let totalCents = 0;
  let invoiceCount = 0;

  for (const item of items) {
    let occurrence = parseISO(item.nextInvoiceDate);

    // Matches buildMonthlyBreakdown: a stale date rolls forward to its next
    // real occurrence rather than being counted as due today.
    while (isBefore(occurrence, windowStart)) {
      occurrence = advance(occurrence, item.costFrequency);
    }

    let occurrences = 0;
    const first = occurrence;

    while (isBefore(occurrence, windowEndExclusive)) {
      occurrences += 1;
      occurrence = advance(occurrence, item.costFrequency);
    }

    if (occurrences === 0) {
      continue;
    }

    const chargeTotal = item.costAmount * occurrences;

    totalCents += chargeTotal;
    invoiceCount += occurrences;
    charges.push({ item, date: first, occurrences, totalCents: chargeTotal });
  }

  charges.sort((a, b) => a.date.getTime() - b.date.getTime());

  return { totalCents, invoiceCount, charges };
}

export type MonthlyBreakdownEntry = {
  monthKey: string;
  label: string;
  date: Date;
  totalCents: number;
};

export function buildMonthlyBreakdown(
  items: CostInput[],
  from: Date = new Date(),
  months = 12,
): MonthlyBreakdownEntry[] {
  const windowStart = startOfMonth(from);
  const windowEndExclusive = addMonths(windowStart, months);

  const entries: MonthlyBreakdownEntry[] = [];
  const indexByKey = new Map<string, number>();

  for (let index = 0; index < months; index += 1) {
    const date = addMonths(windowStart, index);
    const monthKey = format(date, 'yyyy-MM');

    indexByKey.set(monthKey, index);
    entries.push({
      monthKey,
      label: format(date, 'MMM yyyy'),
      date,
      totalCents: 0,
    });
  }

  for (const item of items) {
    let occurrence = parseISO(item.nextInvoiceDate);

    while (isBefore(occurrence, windowStart)) {
      occurrence = advance(occurrence, item.costFrequency);
    }

    while (isBefore(occurrence, windowEndExclusive)) {
      const index = indexByKey.get(format(occurrence, 'yyyy-MM'));

      if (index !== undefined) {
        entries[index].totalCents += item.costAmount;
      }

      occurrence = advance(occurrence, item.costFrequency);
    }
  }

  return entries;
}
