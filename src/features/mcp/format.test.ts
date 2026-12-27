import { describe, expect, it } from 'vitest';

import {
  buildFallbackIconRef,
  dollarsToCents,
  inferKnownServiceDomain,
  normalizeExplicitDomain,
  resolveCollectionMatch,
  resolveRecordedRange,
  resolveUpcomingRange,
} from '@/features/mcp/format';

describe('dollarsToCents', () => {
  it('converts valid USD amounts to integer cents and rejects invalid precision, negatives, and overflow', () => {
    expect(dollarsToCents(0)).toBe(0);
    expect(dollarsToCents(15.99)).toBe(1599);
    expect(dollarsToCents(19.9)).toBe(1990);
    expect(() => dollarsToCents(-1)).toThrow('non-negative');
    expect(() => dollarsToCents(Number.NaN)).toThrow('non-negative');
    expect(() => dollarsToCents(15.999)).toThrow('two decimal places');
    expect(() => dollarsToCents(25_000_000)).toThrow('too large');
  });
});

describe('resolveCollectionMatch', () => {
  const collections = [
    { id: 'col_1', name: 'Personal' },
    { id: 'col_2', name: 'Work Tools' },
  ];

  it('resolves by ID or case-insensitive name and lists available names on miss', () => {
    expect(resolveCollectionMatch(collections, 'col_2')).toEqual(collections[1]);
    expect(resolveCollectionMatch(collections, '  work tools ')).toEqual(collections[1]);
    expect(() => resolveCollectionMatch(collections, 'Missing')).toThrow(
      'Collection "Missing" not found. Available collections: Personal, Work Tools.',
    );
  });
});

describe('invoice date range resolution', () => {
  it('resolves upcoming rolling windows and month windows while rejecting ambiguous inputs', () => {
    expect(resolveUpcomingRange({ today: '2026-10-05', days: 7 })).toEqual({
      startDate: '2026-10-05',
      endDate: '2026-10-12',
      endDateInclusive: '2026-10-11',
    });
    expect(resolveUpcomingRange({ today: '2026-10-05', month: '2026-11' })).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-12-01',
      endDateInclusive: '2026-11-30',
    });
    expect(() => resolveUpcomingRange({ today: '2026-10-05', days: 7, month: '2026-10' })).toThrow(
      'either "days" or "month"',
    );
  });

  it('converts inclusive recorded endDate to an exclusive upper bound and rejects inverted ranges', () => {
    expect(resolveRecordedRange({ month: '2026-02' })).toEqual({
      startDate: '2026-02-01',
      endDateExclusive: '2026-03-01',
    });
    expect(resolveRecordedRange({ startDate: '2026-10-01', endDate: '2026-10-31' })).toEqual({
      startDate: '2026-10-01',
      endDateExclusive: '2026-11-01',
    });
    expect(() => resolveRecordedRange({ startDate: '2026-10-31', endDate: '2026-10-01' })).toThrow('on or after');
    expect(() => resolveRecordedRange({ month: '2026-10', startDate: '2026-10-01' })).toThrow('not both');
  });
});

describe('domain inference and normalization', () => {
  it('resolves popular service names and aliases, normalizes explicit domains, and builds fallback icon refs', () => {
    expect(inferKnownServiceDomain('Netflix')).toBe('netflix.com');
    expect(inferKnownServiceDomain('HBO Max')).toBe('max.com');
    expect(inferKnownServiceDomain('Unknown Service')).toBeNull();
    expect(normalizeExplicitDomain('https://www.Notion.so/pricing?plan=pro')).toBe('notion.so');
    expect(() => normalizeExplicitDomain('https://')).toThrow('valid domain name');
    expect(buildFallbackIconRef('Local Gym & Spa')).toBe('local-gym-and-spa.invalid');
  });
});
