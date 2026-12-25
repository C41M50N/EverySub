import { describe, expect, it } from 'vitest';

import {
  countAttentionDestinations,
  countRoutesByCollection,
  formatUsedByCollections,
  isAttentionHealth,
  partitionSubscriptionsByInclusion,
  sortDestinationsByAttention,
  summarizeCollectionRouting,
} from '@/features/notifications/summary';

describe('isAttentionHealth', () => {
  it('flags needs_attention and failing while excluding ready, healthy, and paused', () => {
    expect(isAttentionHealth('needs_attention')).toBe(true);
    expect(isAttentionHealth('failing')).toBe(true);
    expect(isAttentionHealth('ready')).toBe(false);
    expect(isAttentionHealth('healthy')).toBe(false);
    expect(isAttentionHealth('paused')).toBe(false);
  });
});

describe('sortDestinationsByAttention', () => {
  it('moves attention destinations first while preserving relative order in both groups without mutating input', () => {
    const input = [
      { id: 'healthy-1', health: 'healthy' as const },
      { id: 'failing-1', health: 'failing' as const },
      { id: 'paused-1', health: 'paused' as const },
      { id: 'attention-1', health: 'needs_attention' as const },
      { id: 'ready-1', health: 'ready' as const },
      { id: 'failing-2', health: 'failing' as const },
    ];

    const sorted = sortDestinationsByAttention(input);

    expect(sorted.map((destination) => destination.id)).toEqual([
      'failing-1',
      'attention-1',
      'failing-2',
      'healthy-1',
      'paused-1',
      'ready-1',
    ]);
    expect(input.map((destination) => destination.id)).toEqual([
      'healthy-1',
      'failing-1',
      'paused-1',
      'attention-1',
      'ready-1',
      'failing-2',
    ]);
    expect(sortDestinationsByAttention([])).toEqual([]);
  });
});

describe('countAttentionDestinations', () => {
  it('counts failing and needs_attention destinations when enabled and suppresses them when disabled', () => {
    const destinations = [
      { health: 'healthy' as const },
      { health: 'failing' as const },
      { health: 'paused' as const },
      { health: 'needs_attention' as const },
      { health: 'ready' as const },
    ];

    expect(countAttentionDestinations(destinations, true)).toBe(2);
    expect(countAttentionDestinations(destinations, false)).toBe(0);
    expect(countAttentionDestinations([{ health: 'healthy' }, { health: 'paused' }], true)).toBe(0);
    expect(countAttentionDestinations([], true)).toBe(0);
  });
});

describe('countRoutesByCollection', () => {
  it('counts every destination-kind route per collection across destinations', () => {
    const counts = countRoutesByCollection([
      {
        routes: [{ collectionId: 'personal' }, { collectionId: 'personal' }, { collectionId: 'work' }],
      },
      {
        routes: [{ collectionId: 'personal' }, { collectionId: 'family' }],
      },
      {
        routes: [],
      },
    ]);

    expect([...counts.entries()]).toEqual([
      ['personal', 3],
      ['work', 1],
      ['family', 1],
    ]);
    expect(countRoutesByCollection([]).size).toBe(0);
  });
});

describe('summarizeCollectionRouting', () => {
  it('counts total routes separately from distinct routed collections', () => {
    const summary = summarizeCollectionRouting(
      [
        {
          routes: [{ collectionId: 'personal' }, { collectionId: 'personal' }, { collectionId: 'work' }],
        },
        {
          routes: [{ collectionId: 'personal' }],
        },
      ],
      5,
    );

    expect(summary).toEqual({
      totalRoutes: 4,
      routedCollectionCount: 2,
      totalCollections: 5,
    });
    expect(summarizeCollectionRouting([], 3)).toEqual({
      totalRoutes: 0,
      routedCollectionCount: 0,
      totalCollections: 3,
    });
  });
});

describe('formatUsedByCollections', () => {
  it('returns null when there are no routes', () => {
    expect(formatUsedByCollections([])).toBeNull();
  });

  it('groups repeated collections in first-seen order and truncates past maxVisible', () => {
    const routes = [
      { collectionName: 'Personal', kind: 'renewal_reminder' as const },
      { collectionName: 'Personal', kind: 'monthly_overview' as const },
      { collectionName: 'Work', kind: 'renewal_reminder' as const },
      { collectionName: 'Family', kind: 'monthly_overview' as const },
      { collectionName: 'Side', kind: 'renewal_reminder' as const },
      { collectionName: 'Lab', kind: 'renewal_reminder' as const },
      { collectionName: 'Media', kind: 'monthly_overview' as const },
      { collectionName: 'Cloud', kind: 'renewal_reminder' as const },
      { collectionName: 'Archive', kind: 'monthly_overview' as const },
    ];

    expect(formatUsedByCollections(routes)).toBe('Personal, Work, +6');
    expect(formatUsedByCollections(routes.slice(0, 3))).toBe('Personal, Work');
  });

  it('formats concise kind labels in canonical order and deduplicates repeated kinds', () => {
    const routes = [
      { collectionName: 'Personal', kind: 'monthly_overview' as const },
      { collectionName: 'Personal', kind: 'renewal_reminder' as const },
      { collectionName: 'Personal', kind: 'monthly_overview' as const },
      { collectionName: 'Work', kind: 'renewal_reminder' as const },
      { collectionName: 'Family', kind: 'monthly_overview' as const },
    ];

    expect(formatUsedByCollections(routes, { includeKinds: true, maxVisible: 3 })).toBe(
      'Personal (reminders, overview), Work (reminders), Family (overview)',
    );
    expect(formatUsedByCollections(routes, { includeKinds: true, maxVisible: 1 })).toBe(
      'Personal (reminders, overview), +2',
    );
  });
});

describe('partitionSubscriptionsByInclusion', () => {
  it('splits subscriptions into included and excluded groups while preserving order', () => {
    const subscriptions = [
      { id: 'netflix', notificationsIncluded: true },
      { id: 'icloud', notificationsIncluded: false },
      { id: 'spotify', notificationsIncluded: true },
      { id: 'domain', notificationsIncluded: false },
    ];

    expect(partitionSubscriptionsByInclusion(subscriptions)).toEqual({
      included: [
        { id: 'netflix', notificationsIncluded: true },
        { id: 'spotify', notificationsIncluded: true },
      ],
      excluded: [
        { id: 'icloud', notificationsIncluded: false },
        { id: 'domain', notificationsIncluded: false },
      ],
    });
    expect(partitionSubscriptionsByInclusion([])).toEqual({ included: [], excluded: [] });
  });
});
