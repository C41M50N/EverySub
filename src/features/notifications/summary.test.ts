import { describe, expect, it } from 'vitest';

import {
  countAttentionDestinations,
  formatUsedByCollections,
  sortDestinationsByAttention,
  summarizeCollectionRouting,
} from '@/features/notifications/summary';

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
  it('groups collections in first-seen order, formats canonical kinds, truncates overflow, and returns null when empty', () => {
    expect(formatUsedByCollections([])).toBeNull();

    const routes = [
      { collectionName: 'Personal', kind: 'monthly_overview' as const },
      { collectionName: 'Personal', kind: 'renewal_reminder' as const },
      { collectionName: 'Personal', kind: 'monthly_overview' as const },
      { collectionName: 'Work', kind: 'renewal_reminder' as const },
      { collectionName: 'Family', kind: 'monthly_overview' as const },
    ];

    expect(formatUsedByCollections(routes)).toBe('Personal, Work, +1');
    expect(formatUsedByCollections(routes, { includeKinds: true, maxVisible: 3 })).toBe(
      'Personal (reminders, overview), Work (reminders), Family (overview)',
    );
    expect(formatUsedByCollections(routes, { includeKinds: true, maxVisible: 1 })).toBe(
      'Personal (reminders, overview), +2',
    );
  });
});
