import { PLAN_LIMITS, type SmartImportPlanLimits } from '@/features/plans/config';
import type { AiUsageStatus } from '@/lib/db/ai-usage-schema';

export const DAILY_USAGE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MONTHLY_USAGE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const DAILY_REMAINING_NOTICE_THRESHOLD = 2;
const MONTHLY_REMAINING_NOTICE_THRESHOLD = 3;

/** `SMART_IMPORT_TIMEOUT_MS` (5 min) plus a 1-minute margin before treating a `started` run as crashed. */
export const RUN_IN_PROGRESS_MS = 6 * 60 * 1000;

export const RUN_IN_PROGRESS_MESSAGE = 'Another smart import is still running. Try again when it finishes.';

export type UsageRun = { status: AiUsageStatus; createdAt: Date };

export type SmartImportUsage =
  | {
      status: 'available';
      successesRemaining: number | null;
      window: 'lifetime' | 'month' | 'day' | null;
    }
  | { status: 'lifetime_limit'; limit: number }
  | { status: 'monthly_limit'; limit: number; availableAt: Date }
  | { status: 'daily_limit'; availableAt: Date }
  | { status: 'attempt_limit'; availableAt: Date };

function getLimitResetAt(runs: UsageRun[], limit: number, windowMs: number): Date | null {
  if (runs.length < limit) {
    return null;
  }

  const sorted = [...runs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const blocking = sorted[sorted.length - limit];

  return blocking ? new Date(blocking.createdAt.getTime() + windowMs) : null;
}

export function evaluateSmartImportUsage(
  runs: UsageRun[],
  now: Date,
  limits: SmartImportPlanLimits = PLAN_LIMITS.pro.smartImport,
): SmartImportUsage {
  const allSuccesses = runs.filter((run) => run.status === 'succeeded');

  if (limits.lifetimeSuccesses !== null && allSuccesses.length >= limits.lifetimeSuccesses) {
    return { status: 'lifetime_limit', limit: limits.lifetimeSuccesses };
  }

  const dayStart = now.getTime() - DAILY_USAGE_WINDOW_MS;
  const dailyAttempts = runs.filter((run) => run.createdAt.getTime() > dayStart);
  const dailySuccesses = dailyAttempts.filter((run) => run.status === 'succeeded');

  const monthStart = now.getTime() - MONTHLY_USAGE_WINDOW_MS;
  const monthlySuccesses =
    limits.monthlySuccesses !== null ? allSuccesses.filter((run) => run.createdAt.getTime() > monthStart) : [];

  const monthlyResetAt =
    limits.monthlySuccesses !== null
      ? getLimitResetAt(monthlySuccesses, limits.monthlySuccesses, MONTHLY_USAGE_WINDOW_MS)
      : null;
  const attemptResetAt = getLimitResetAt(dailyAttempts, limits.dailyAttempts, DAILY_USAGE_WINDOW_MS);
  const dailyResetAt = getLimitResetAt(dailySuccesses, limits.dailySuccesses, DAILY_USAGE_WINDOW_MS);

  // Every active window must clear before another run, so report the latest reset.
  const blockers: Array<
    | { status: 'monthly_limit'; limit: number; availableAt: Date }
    | { status: 'attempt_limit'; availableAt: Date }
    | { status: 'daily_limit'; availableAt: Date }
  > = [];

  if (monthlyResetAt && limits.monthlySuccesses !== null) {
    blockers.push({ status: 'monthly_limit', limit: limits.monthlySuccesses, availableAt: monthlyResetAt });
  }

  if (attemptResetAt) {
    blockers.push({ status: 'attempt_limit', availableAt: attemptResetAt });
  }

  if (dailyResetAt) {
    blockers.push({ status: 'daily_limit', availableAt: dailyResetAt });
  }

  if (blockers.length > 0) {
    blockers.sort((a, b) => b.availableAt.getTime() - a.availableAt.getTime());
    return blockers[0];
  }

  const dailyRemaining = limits.dailySuccesses - dailySuccesses.length;

  if (limits.lifetimeSuccesses !== null) {
    const lifetimeRemaining = limits.lifetimeSuccesses - allSuccesses.length;

    return lifetimeRemaining <= dailyRemaining
      ? { status: 'available', successesRemaining: lifetimeRemaining, window: 'lifetime' }
      : { status: 'available', successesRemaining: dailyRemaining, window: 'day' };
  }

  if (limits.monthlySuccesses !== null) {
    const monthlyRemaining = limits.monthlySuccesses - monthlySuccesses.length;

    return dailyRemaining <= monthlyRemaining
      ? { status: 'available', successesRemaining: dailyRemaining, window: 'day' }
      : { status: 'available', successesRemaining: monthlyRemaining, window: 'month' };
  }

  return { status: 'available', successesRemaining: dailyRemaining, window: 'day' };
}

export function hasRunInProgress(runs: UsageRun[], now: Date): boolean {
  return runs.some((run) => run.status === 'started' && now.getTime() - run.createdAt.getTime() < RUN_IN_PROGRESS_MS);
}

export function formatWaitTime(availableAt: Date, now: Date): string {
  const minutes = Math.max(1, Math.ceil((availableAt.getTime() - now.getTime()) / 60_000));

  if (minutes < 60) {
    return `${minutes}m`;
  }

  if (minutes < 24 * 60) {
    return `${Math.ceil(minutes / 60)}h`;
  }

  return `${Math.ceil(minutes / (24 * 60))}d`;
}

export function getSmartImportUsageMessage(usage: SmartImportUsage, now: Date): string | null {
  switch (usage.status) {
    case 'available': {
      const remaining = usage.successesRemaining;

      if (remaining === null || usage.window === null) {
        return null;
      }

      const noun = remaining === 1 ? 'import' : 'imports';

      if (usage.window === 'lifetime') {
        return `${remaining} starter smart ${noun} left`;
      }

      if (usage.window === 'day') {
        return remaining <= DAILY_REMAINING_NOTICE_THRESHOLD ? `${remaining} smart ${noun} left today` : null;
      }

      return remaining <= MONTHLY_REMAINING_NOTICE_THRESHOLD ? `${remaining} smart ${noun} left this month` : null;
    }
    case 'lifetime_limit': {
      const proMonthly = PLAN_LIMITS.pro.smartImport.monthlySuccesses;

      return `You’ve used your ${usage.limit} starter smart imports. Upgrade to Pro for up to ${proMonthly} a month.`;
    }
    case 'monthly_limit':
      return `You’ve used all ${usage.limit} smart imports for the last 30 days. Available again in ${formatWaitTime(usage.availableAt, now)}.`;
    case 'daily_limit':
      return `Smart import is available again in ${formatWaitTime(usage.availableAt, now)}`;
    case 'attempt_limit':
      return `Too many attempts. Try again in ${formatWaitTime(usage.availableAt, now)}.`;
  }
}
