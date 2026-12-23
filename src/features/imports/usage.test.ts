import { describe, expect, it } from 'vitest';

import {
  evaluateSmartImportUsage,
  formatWaitTime,
  getSmartImportUsageMessage,
  hasRunInProgress,
  type UsageRun,
} from '@/features/imports/usage';
import { PLAN_LIMITS } from '@/features/plans/config';
import type { AiUsageStatus } from '@/lib/db/ai-usage-schema';

const now = new Date('2026-09-26T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function runsHoursAgo(status: AiUsageStatus, hoursAgo: number[]): UsageRun[] {
  return hoursAgo.map((hours) => ({ status, createdAt: new Date(now.getTime() - hours * HOUR) }));
}

function runsDaysAgo(status: AiUsageStatus, daysAgo: number[]): UsageRun[] {
  return daysAgo.map((days) => ({ status, createdAt: new Date(now.getTime() - days * DAY) }));
}

describe('evaluateSmartImportUsage', () => {
  it('counts remaining daily runs on Pro and ignores non-successes for the success cap', () => {
    expect(evaluateSmartImportUsage([], now, PLAN_LIMITS.pro.smartImport)).toEqual({
      status: 'available',
      successesRemaining: 5,
      window: 'day',
    });

    const history = [
      ...runsHoursAgo('succeeded', [1, 2, 3]),
      ...runsHoursAgo('failed', [4, 5]),
      ...runsHoursAgo('cancelled', [6]),
      ...runsHoursAgo('started', [7]),
    ];

    expect(evaluateSmartImportUsage(history, now, PLAN_LIMITS.pro.smartImport)).toEqual({
      status: 'available',
      successesRemaining: 2,
      window: 'day',
    });
  });

  it('enforces the Free lifetime starter limit across any timeframe', () => {
    const oneOldRun = runsDaysAgo('succeeded', [90]);
    expect(evaluateSmartImportUsage(oneOldRun, now, PLAN_LIMITS.free.smartImport)).toEqual({
      status: 'available',
      successesRemaining: 1,
      window: 'lifetime',
    });

    const twoOldRuns = runsDaysAgo('succeeded', [120, 45]);
    expect(evaluateSmartImportUsage(twoOldRuns, now, PLAN_LIMITS.free.smartImport)).toEqual({
      status: 'lifetime_limit',
      limit: 2,
    });
  });

  it('enforces the Pro rolling 30-day limit and ignores runs older than 30 days', () => {
    // 14 recent successes + 2 older than 30 days -> 1 left this month (tighter than 5/day).
    const almostFull = [...runsDaysAgo('succeeded', [35, 30, 25, 23, 21, 19, 17, 15, 13, 11, 9, 7, 5, 4, 3, 2])];
    expect(evaluateSmartImportUsage(almostFull, now, PLAN_LIMITS.pro.smartImport)).toEqual({
      status: 'available',
      successesRemaining: 1,
      window: 'month',
    });

    // 15th success inside 30 days blocks until the oldest (25 days ago) leaves the 30-day window.
    const full = [...almostFull, ...runsHoursAgo('succeeded', [1])];
    expect(evaluateSmartImportUsage(full, now, PLAN_LIMITS.pro.smartImport)).toEqual({
      status: 'monthly_limit',
      limit: 15,
      availableAt: new Date(now.getTime() + 5 * DAY),
    });
  });

  it('blocks after 5 daily successes until the oldest one leaves the 24-hour window', () => {
    expect(evaluateSmartImportUsage(runsHoursAgo('succeeded', [22, 20, 10, 8, 4, 1]), now)).toEqual({
      status: 'daily_limit',
      availableAt: new Date(now.getTime() + 4 * HOUR),
    });
  });

  it('blocks after 15 attempts of any status and reports whichever limit clears latest', () => {
    const attemptBlocked = [
      ...runsHoursAgo('failed', [23, 22, 21, 20, 19]),
      ...runsHoursAgo('cancelled', [18, 17, 16, 15, 14]),
      ...runsHoursAgo('started', [13, 12, 11]),
      ...runsHoursAgo('succeeded', [10, 9]),
    ];
    expect(evaluateSmartImportUsage(attemptBlocked, now)).toEqual({
      status: 'attempt_limit',
      availableAt: new Date(now.getTime() + 1 * HOUR),
    });

    const dailyLaterThanAttempt = [
      ...runsHoursAgo('succeeded', [22, 21, 20, 19, 2]),
      ...runsHoursAgo('failed', [23, 18, 17, 16, 15, 14, 13, 12, 11, 10]),
    ];
    expect(evaluateSmartImportUsage(dailyLaterThanAttempt, now)).toEqual({
      status: 'daily_limit',
      availableAt: new Date(now.getTime() + 2 * HOUR),
    });
  });
});

describe('hasRunInProgress', () => {
  it('treats a recent started run as in progress and ignores finished or crashed runs', () => {
    expect(hasRunInProgress(runsHoursAgo('started', [0.05]), now)).toBe(true);
    expect(hasRunInProgress([...runsHoursAgo('succeeded', [0.01]), ...runsHoursAgo('failed', [0.02])], now)).toBe(
      false,
    );
    expect(hasRunInProgress(runsHoursAgo('started', [0.2]), now)).toBe(false);
  });
});

describe('getSmartImportUsageMessage', () => {
  it('formats starter, daily, monthly, and blocked states', () => {
    expect(getSmartImportUsageMessage({ status: 'available', successesRemaining: 2, window: 'lifetime' }, now)).toBe(
      '2 starter smart imports left',
    );
    expect(getSmartImportUsageMessage({ status: 'available', successesRemaining: 1, window: 'lifetime' }, now)).toBe(
      '1 starter smart import left',
    );
    expect(getSmartImportUsageMessage({ status: 'available', successesRemaining: 3, window: 'day' }, now)).toBeNull();
    expect(getSmartImportUsageMessage({ status: 'available', successesRemaining: 2, window: 'day' }, now)).toBe(
      '2 smart imports left today',
    );
    expect(getSmartImportUsageMessage({ status: 'available', successesRemaining: 4, window: 'month' }, now)).toBeNull();
    expect(getSmartImportUsageMessage({ status: 'available', successesRemaining: 3, window: 'month' }, now)).toBe(
      '3 smart imports left this month',
    );
    expect(getSmartImportUsageMessage({ status: 'lifetime_limit', limit: 2 }, now)).toBe(
      'You’ve used your 2 starter smart imports. Upgrade to Pro for up to 15 a month.',
    );
    expect(
      getSmartImportUsageMessage(
        { status: 'monthly_limit', limit: 15, availableAt: new Date(now.getTime() + 3 * DAY) },
        now,
      ),
    ).toBe('You’ve used all 15 smart imports for the last 30 days. Available again in 3d.');
  });
});

describe('formatWaitTime', () => {
  it('rounds up to minutes under an hour, hours under a day, and days after that', () => {
    expect(formatWaitTime(new Date(now.getTime() + 20_000), now)).toBe('1m');
    expect(formatWaitTime(new Date(now.getTime() + 45 * 60_000), now)).toBe('45m');
    expect(formatWaitTime(new Date(now.getTime() + HOUR), now)).toBe('1h');
    expect(formatWaitTime(new Date(now.getTime() + HOUR + 60_000), now)).toBe('2h');
    expect(formatWaitTime(new Date(now.getTime() + DAY), now)).toBe('1d');
    expect(formatWaitTime(new Date(now.getTime() + 2 * DAY + HOUR), now)).toBe('3d');
  });
});
