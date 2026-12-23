export const TEST_NOTIFICATION_WINDOW_MS = 60 * 60 * 1000;

export type TestRateLimitToken = { timestamp: number };

export type TestRateLimiter = {
  tryConsume: (userId: string, limit: number, now: Date) => TestRateLimitToken | null;
  release: (userId: string, token: TestRateLimitToken) => void;
};

/**
 * In-memory per-user sliding window limiter for test notifications.
 * Runs alongside the database-backed per-destination cooldown so rapid test
 * sends across destinations still hit an hourly guardrail without a migration.
 */
export function createTestRateLimiter(windowMs = TEST_NOTIFICATION_WINDOW_MS): TestRateLimiter {
  const sendsByUser = new Map<string, TestRateLimitToken[]>();

  function getActiveTokens(userId: string, now: Date): TestRateLimitToken[] {
    const cutoff = now.getTime() - windowMs;
    const active = (sendsByUser.get(userId) ?? []).filter((entry) => entry.timestamp > cutoff);

    if (active.length === 0) {
      sendsByUser.delete(userId);
    } else {
      sendsByUser.set(userId, active);
    }

    return active;
  }

  return {
    tryConsume(userId, limit, now) {
      if (limit <= 0) {
        return null;
      }

      const active = getActiveTokens(userId, now);

      if (active.length >= limit) {
        return null;
      }

      const token: TestRateLimitToken = { timestamp: now.getTime() };
      active.push(token);
      sendsByUser.set(userId, active);

      return token;
    },
    release(userId, token) {
      const existing = sendsByUser.get(userId);

      if (!existing) {
        return;
      }

      const next = existing.filter((entry) => entry !== token);

      if (next.length === 0) {
        sendsByUser.delete(userId);
      } else {
        sendsByUser.set(userId, next);
      }
    },
  };
}
