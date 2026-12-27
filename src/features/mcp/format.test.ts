import { describe, expect, it } from 'vitest';

import { projectInvoices } from '@/features/invoices/domain';
import {
  assertBoundedIsoDate,
  buildFallbackIconRef,
  dollarsToCents,
  formatPublicDomain,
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

describe('invoice date range and projection bounds', () => {
  it('clamps current-month projections to today and rejects past or far-future months', () => {
    expect(resolveUpcomingRange({ today: '2026-10-05', days: 7 })).toEqual({
      startDate: '2026-10-05',
      endDate: '2026-10-12',
      endDateInclusive: '2026-10-11',
    });
    expect(resolveUpcomingRange({ today: '2026-10-05', month: '2026-10' })).toEqual({
      startDate: '2026-10-05',
      endDate: '2026-11-01',
      endDateInclusive: '2026-10-31',
    });
    expect(resolveUpcomingRange({ today: '2026-10-05', month: '2028-10' })).toEqual({
      startDate: '2028-10-01',
      endDate: '2028-11-01',
      endDateInclusive: '2028-10-31',
    });
    expect(() => resolveUpcomingRange({ today: '2026-10-05', month: '2026-09' })).toThrow(
      'between 2026-10 and 2028-10',
    );
    expect(() => resolveUpcomingRange({ today: '2026-10-05', month: '9999-11' })).toThrow(
      'between 2026-10 and 2028-10',
    );
    expect(() => resolveUpcomingRange({ today: '2026-10-05', days: 7, month: '2026-10' })).toThrow(
      'either "days" or "month"',
    );
  });

  it('converts inclusive recorded endDate to an exclusive upper bound and rejects inverted or out-of-range dates', () => {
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
    expect(() => assertBoundedIsoDate('0001-01-01', 'nextInvoiceDate')).toThrow('between 2000-01-01 and 2100-12-31');
    expect(() => assertBoundedIsoDate('9999-12-31', 'nextInvoiceDate')).toThrow('between 2000-01-01 and 2100-12-31');
  });

  it('fast-forwards decades-old schedules accurately when projecting invoices', () => {
    const projected = projectInvoices(
      [
        {
          id: 'sub_old',
          name: 'Weekly Pass',
          iconRef: 'example.com',
          category: null,
          costAmount: 500,
          costFrequency: 'weekly',
          nextInvoiceDate: '2000-01-03',
        },
      ],
      { startDate: '2026-10-05', endDate: '2026-10-19' },
    );

    expect(projected.map((item) => item.date)).toEqual(['2026-10-05', '2026-10-12']);
  });
});

describe('domain inference and normalization', () => {
  it('resolves popular services, validates explicit hostnames strictly, and hides fallback placeholders', () => {
    expect(inferKnownServiceDomain('Netflix')).toBe('netflix.com');
    expect(inferKnownServiceDomain('HBO Max')).toBe('max.com');
    expect(inferKnownServiceDomain('Unknown Service')).toBeNull();
    expect(normalizeExplicitDomain('https://www.Notion.so/pricing?plan=pro')).toBe('notion.so');
    expect(() => normalizeExplicitDomain('https://')).toThrow('valid domain name');
    expect(() => normalizeExplicitDomain('not a domain')).toThrow('valid domain name');
    expect(() => normalizeExplicitDomain('user:pw@evil.com')).toThrow('valid domain name');
    expect(() => normalizeExplicitDomain('localhost')).toThrow('valid domain name');
    expect(buildFallbackIconRef('Local Gym & Spa')).toBe('local-gym-and-spa.invalid');
    expect(formatPublicDomain('local-gym-and-spa.invalid')).toBeNull();
    expect(formatPublicDomain('netflix.com')).toBe('netflix.com');
  });
});
