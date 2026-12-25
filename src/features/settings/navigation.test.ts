import { describe, expect, it } from 'vitest';

import { resolveSettingsBackCollection } from '@/features/settings/navigation';

describe('resolveSettingsBackCollection', () => {
  const collections = [
    { id: 'personal', name: 'Personal' },
    { id: 'work', name: 'Work' },
    { id: 'family', name: 'Family' },
  ];

  it('prefers lastVisitedCollectionId, falls back to activeSettingsCollectionId, then first collection, or null', () => {
    expect(
      resolveSettingsBackCollection({
        collections,
        lastVisitedCollectionId: 'family',
        activeSettingsCollectionId: 'work',
      }),
    ).toEqual({ id: 'family', name: 'Family' });

    expect(
      resolveSettingsBackCollection({
        collections,
        lastVisitedCollectionId: 'deleted-collection',
        activeSettingsCollectionId: 'work',
      }),
    ).toEqual({ id: 'work', name: 'Work' });

    expect(
      resolveSettingsBackCollection({
        collections,
        lastVisitedCollectionId: 'deleted-collection',
        activeSettingsCollectionId: 'also-deleted',
      }),
    ).toEqual({ id: 'personal', name: 'Personal' });

    expect(
      resolveSettingsBackCollection({
        collections: [],
        lastVisitedCollectionId: 'personal',
        activeSettingsCollectionId: 'work',
      }),
    ).toBeNull();
  });
});
