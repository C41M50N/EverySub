import { describe, expect, it } from 'vitest';

import { resolveSettingsBackCollection, shouldHandleSettingsEscape } from '@/features/settings/navigation';

describe('resolveSettingsBackCollection', () => {
  const collections = [
    { id: 'personal', name: 'Personal' },
    { id: 'work', name: 'Work' },
    { id: 'family', name: 'Family' },
  ];

  it('prefers lastVisitedCollectionId, falls back to activeSettingsCollectionId, then first collection', () => {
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
        lastVisitedCollectionId: null,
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

    expect(resolveSettingsBackCollection({ collections })).toEqual({ id: 'personal', name: 'Personal' });
  });

  it('returns null when there are no collections', () => {
    expect(
      resolveSettingsBackCollection({
        collections: [],
        lastVisitedCollectionId: 'personal',
        activeSettingsCollectionId: 'work',
      }),
    ).toBeNull();
  });
});

describe('shouldHandleSettingsEscape', () => {
  const plainEscape = {
    key: 'Escape',
    defaultPrevented: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    targetIsEditable: false,
    hasOpenOverlay: false,
  };

  it('allows a plain Escape keypress when no editable target or overlay is active', () => {
    expect(shouldHandleSettingsEscape(plainEscape)).toBe(true);
  });

  it.each([
    { label: 'a non-Escape key', overrides: { key: 'Enter' } },
    { label: 'an already prevented event', overrides: { defaultPrevented: true } },
    { label: 'Meta+Escape', overrides: { metaKey: true } },
    { label: 'Ctrl+Escape', overrides: { ctrlKey: true } },
    { label: 'Alt+Escape', overrides: { altKey: true } },
    { label: 'an editable target', overrides: { targetIsEditable: true } },
    { label: 'an open overlay', overrides: { hasOpenOverlay: true } },
  ])('ignores $label', ({ overrides }) => {
    expect(shouldHandleSettingsEscape({ ...plainEscape, ...overrides })).toBe(false);
  });
});
