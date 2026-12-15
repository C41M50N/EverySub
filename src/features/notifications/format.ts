import { formatCurrencyFromCents } from '@/features/subscriptions/cost';

export const BRAND_COLOR = '#0069a8';

export const formatUsd = formatCurrencyFromCents;

// Format date keys from UTC fields so the server's time zone can't shift calendar dates.
function dateKeyToUtc(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, day ?? 1));
}

const shortDateFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const weekdayDateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const longDateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});
const monthFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const monthNameFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' });

export function formatShortDate(dateKey: string): string {
  return shortDateFormat.format(dateKeyToUtc(dateKey));
}

export function formatWeekdayDate(dateKey: string): string {
  return weekdayDateFormat.format(dateKeyToUtc(dateKey));
}

export function formatLongDate(dateKey: string): string {
  return longDateFormat.format(dateKeyToUtc(dateKey));
}

export function formatMonth(monthKey: string): string {
  return monthFormat.format(dateKeyToUtc(`${monthKey}-01`));
}

export function formatMonthName(monthKey: string): string {
  return monthNameFormat.format(dateKeyToUtc(`${monthKey}-01`));
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
