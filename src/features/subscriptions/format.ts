import { differenceInCalendarDays, differenceInCalendarMonths, format, parseISO, startOfDay } from 'date-fns';

const DAY_PRECISION_LIMIT = 60;

export function formatInvoiceDate(isoDate: string): string {
  return format(parseISO(isoDate), 'MMM d, yyyy');
}

export function formatDeactivatedDate(date: Date | string): string {
  return format(new Date(date), 'MMM d, yyyy');
}

export function formatDeactivatedDateTime(date: Date | string): string {
  return format(new Date(date), 'PPpp');
}

function pluralize(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

export function formatUpcomingDay(isoDate: string, now: Date = new Date()): string {
  const target = parseISO(isoDate);
  const days = differenceInCalendarDays(startOfDay(target), startOfDay(now));

  if (days === 0) {
    return 'today';
  }

  if (days === 1) {
    return 'tomorrow';
  }

  return days > 1 && days < 7 ? `on ${format(target, 'EEEE')}` : `on ${format(target, 'MMM d')}`;
}

export function formatInvoiceDistance(isoDate: string, now: Date = new Date()): string {
  const target = startOfDay(parseISO(isoDate));
  const today = startOfDay(now);
  const days = differenceInCalendarDays(target, today);

  if (days === 0) {
    return 'Today';
  }

  if (days === 1) {
    return 'Tomorrow';
  }

  if (days === -1) {
    return 'Yesterday';
  }

  if (Math.abs(days) <= DAY_PRECISION_LIMIT) {
    return days > 0 ? `in ${pluralize(days, 'day')}` : `${pluralize(-days, 'day')} ago`;
  }

  const months = differenceInCalendarMonths(target, today);

  return months > 0 ? `in ${pluralize(months, 'month')}` : `${pluralize(-months, 'month')} ago`;
}
