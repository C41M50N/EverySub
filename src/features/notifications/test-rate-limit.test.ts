import { describe, expect, it } from 'vitest';

import { createTestRateLimiter } from '@/features/notifications/test-rate-limit';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('createTestRateLimiter', () => {
  it('enforces a rolling hourly limit per user and supports releasing unused slots', () => {
    const limiter = createTestRateLimiter(HOUR);
    const start = new Date('2026-10-01T12:00:00.000Z');

    const first = limiter.tryConsume('alice', 2, start);
    const second = limiter.tryConsume('alice', 2, new Date(start.getTime() + 10 * MINUTE));

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(limiter.tryConsume('alice', 2, new Date(start.getTime() + 20 * MINUTE))).toBeNull();
    expect(limiter.tryConsume('bob', 2, new Date(start.getTime() + 20 * MINUTE))).not.toBeNull();

    limiter.release('alice', second!);
    expect(limiter.tryConsume('alice', 2, new Date(start.getTime() + 25 * MINUTE))).not.toBeNull();
    expect(limiter.tryConsume('alice', 2, new Date(start.getTime() + 30 * MINUTE))).toBeNull();

    expect(limiter.tryConsume('alice', 2, new Date(start.getTime() + HOUR))).not.toBeNull();
  });
});
