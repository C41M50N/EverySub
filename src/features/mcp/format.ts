import { addDays, parseISO } from 'date-fns';
import slugify from 'slugify';

import { normalizeDomain } from '@/features/imports/smart-import/candidates';
import { getMonthRange, toDateKey } from '@/features/invoices/domain';
import { POPULAR_SERVICES } from '@/features/onboarding/popular-services';
import { formatCurrencyFromCents } from '@/features/subscriptions/cost';
import { MAX_COST_AMOUNT_CENTS } from '@/features/subscriptions/schema';
import { describeErrorSafely, UserFacingError } from '@/lib/errors';

export const PROJECTED_INVOICES_NOTE =
  'Projected upcoming charges based on current subscription schedules, not confirmed payments.';

export const RECORDED_INVOICES_NOTE =
  'Recorded schedule snapshots created when scheduled dates became due, not proof that a payment succeeded.';

export const COST_SUMMARY_NOTE =
  'Effective monthly and yearly figures normalize mixed billing schedules in USD for comparison. Upcoming figures are expected charges, not confirmed payments.';

export const DEFAULT_UPCOMING_DAYS = 30;
export const MAX_UPCOMING_DAYS = 365;
export const DEFAULT_RECORDED_LIMIT = 100;
export const MAX_RECORDED_LIMIT = 500;

export function dollarsToCents(amountUsd: number): number {
  if (!Number.isFinite(amountUsd) || amountUsd < 0) {
    throw new UserFacingError('Cost must be a non-negative USD amount.');
  }

  const scaled = amountUsd * 100;
  const cents = Math.round(scaled);

  if (Math.abs(scaled - cents) > 1e-6) {
    throw new UserFacingError('Cost can have at most two decimal places.');
  }

  if (!Number.isSafeInteger(cents) || cents > MAX_COST_AMOUNT_CENTS) {
    throw new UserFacingError('Cost is too large.');
  }

  return cents;
}

export function centsToUsd(cents: number): number {
  return Math.round(cents) / 100;
}

export function formatUsdSummary(cents: number) {
  const roundedCents = Math.round(cents);

  return {
    amountCents: roundedCents,
    amountUsd: centsToUsd(roundedCents),
    formatted: formatCurrencyFromCents(roundedCents),
  };
}

export function resolveCollectionMatch<T extends { id: string; name: string }>(
  collections: readonly T[],
  query: string,
): T {
  const trimmed = query.trim();

  if (!trimmed) {
    throw new UserFacingError('Collection cannot be empty.');
  }

  const byId = collections.find((collection) => collection.id === trimmed);

  if (byId) {
    return byId;
  }

  const lower = trimmed.toLowerCase();
  const byName = collections.find((collection) => collection.name.toLowerCase() === lower);

  if (byName) {
    return byName;
  }

  const available = collections.map((collection) => collection.name).join(', ');

  throw new UserFacingError(
    available
      ? `Collection "${trimmed}" not found. Available collections: ${available}.`
      : `Collection "${trimmed}" not found.`,
  );
}

export function resolveUpcomingRange(input: { today: string; days?: number; month?: string }): {
  startDate: string;
  endDate: string;
  endDateInclusive: string;
} {
  if (input.days !== undefined && input.month !== undefined) {
    throw new UserFacingError('Provide either "days" or "month", not both.');
  }

  if (input.month !== undefined) {
    const { startDate, endDate } = getMonthRange(input.month);
    const endDateInclusive = toDateKey(addDays(parseISO(endDate), -1));

    return { startDate, endDate, endDateInclusive };
  }

  const days = input.days ?? DEFAULT_UPCOMING_DAYS;
  const start = parseISO(input.today);
  const endExclusive = addDays(start, days);

  return {
    startDate: input.today,
    endDate: toDateKey(endExclusive),
    endDateInclusive: toDateKey(addDays(endExclusive, -1)),
  };
}

export function resolveRecordedRange(input: { month?: string; startDate?: string; endDate?: string }): {
  startDate?: string;
  endDateExclusive?: string;
} {
  if (input.month !== undefined && (input.startDate !== undefined || input.endDate !== undefined)) {
    throw new UserFacingError('Provide either "month" or "startDate"/"endDate", not both.');
  }

  if (input.month !== undefined) {
    const { startDate, endDate } = getMonthRange(input.month);

    return { startDate, endDateExclusive: endDate };
  }

  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new UserFacingError('"endDate" must be on or after "startDate".');
  }

  return {
    startDate: input.startDate,
    endDateExclusive: input.endDate ? toDateKey(addDays(parseISO(input.endDate), 1)) : undefined,
  };
}

export function inferKnownServiceDomain(serviceName: string): string | null {
  const key = serviceName.trim().toLowerCase();

  if (!key) {
    return null;
  }

  for (const service of POPULAR_SERVICES) {
    if (service.name.toLowerCase() === key) {
      return service.domain;
    }

    if (service.aliases?.some((alias) => alias.toLowerCase() === key)) {
      return service.domain;
    }
  }

  return null;
}

export function buildFallbackIconRef(serviceName: string): string {
  const slug = slugify(serviceName, { lower: true, strict: true });

  return slug ? `${slug}.invalid` : 'subscription.invalid';
}

export function normalizeExplicitDomain(domain: string): string {
  const normalized = normalizeDomain(domain);

  if (!normalized || normalized.length > 200) {
    throw new UserFacingError('Provide a valid domain name (for example, "netflix.com").');
  }

  return normalized;
}

export function jsonToolResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

export function errorToolResult(message: string) {
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: message }],
  };
}

export async function runMcpTool(fallbackMessage: string, run: () => Promise<unknown>) {
  try {
    const payload = await run();

    return jsonToolResult(payload);
  } catch (error) {
    if (error instanceof UserFacingError) {
      return errorToolResult(error.message);
    }

    console.error(describeErrorSafely(error));

    return errorToolResult(fallbackMessage);
  }
}
