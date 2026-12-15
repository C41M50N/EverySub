import { describe, expect, it } from 'vitest';

import { canDeliver, getReminderDestinations } from '@/features/notifications/reminder-setup';
import type { DestinationHealth } from '@/features/notifications/server';

const schedule = { timeZone: 'America/New_York', reminderLeadDays: 3 };

function destination(
  overrides: Partial<{
    paused: boolean;
    health: DestinationHealth;
    renewal_reminder: boolean;
    monthly_overview: boolean;
  }> = {},
) {
  return {
    paused: overrides.paused ?? false,
    health: overrides.health ?? 'ready',
    collectionRoutes: {
      renewal_reminder: overrides.renewal_reminder ?? true,
      monthly_overview: overrides.monthly_overview ?? false,
    },
  };
}

describe('canDeliver', () => {
  it('accepts active destinations (including failing) and rejects paused or blocked ones', () => {
    expect(canDeliver({ paused: false, health: 'ready' })).toBe(true);
    expect(canDeliver({ paused: false, health: 'healthy' })).toBe(true);
    expect(canDeliver({ paused: false, health: 'failing' })).toBe(true);
    expect(canDeliver({ paused: true, health: 'paused' })).toBe(false);
    expect(canDeliver({ paused: true, health: 'needs_attention' })).toBe(false);
    expect(canDeliver({ paused: false, health: 'needs_attention' })).toBe(false);
  });
});

describe('getReminderDestinations', () => {
  it('returns only deliverable destinations with the renewal reminder route on when a schedule exists', () => {
    const routed = destination();
    const unrouted = destination({ renewal_reminder: false });
    const overviewOnly = destination({ renewal_reminder: false, monthly_overview: true });
    const paused = destination({ paused: true, health: 'paused' });
    const blocked = destination({ health: 'needs_attention' });

    expect(
      getReminderDestinations({ schedule, destinations: [routed, unrouted, overviewOnly, paused, blocked] }),
    ).toEqual([routed]);
    expect(getReminderDestinations({ schedule: null, destinations: [routed] })).toEqual([]);
  });
});
