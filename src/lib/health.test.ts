import { afterEach, describe, expect, it, vi } from 'vitest';

import { handleHealthCheck } from '@/lib/health';

afterEach(() => {
  vi.useRealTimers();
});

describe('handleHealthCheck', () => {
  it('returns 200 with no-store and passes a Postgres query timeout on GET', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] });
    const logError = vi.fn();

    const response = await handleHealthCheck({ method: 'GET', client: { query }, logError });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    await expect(response.text()).resolves.toBe('OK');
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ query_timeout: 5_000 }));
    expect(logError).not.toHaveBeenCalled();
  });

  it('returns 200 with an empty body and matching headers on HEAD', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] });

    const response = await handleHealthCheck({ method: 'HEAD', client: { query }, logError: vi.fn() });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    await expect(response.text()).resolves.toBe('');
  });

  it('returns 503 with no-store, hides internal details, and logs sanitized diagnostics on error', async () => {
    const dbError = Object.assign(
      new Error('connect ECONNREFUSED postgres://everysub:s3cr3t@db.internal:5432/everysub'),
      { code: 'ECONNREFUSED' },
    );
    const query = vi.fn().mockRejectedValue(dbError);
    const logError = vi.fn();

    const response = await handleHealthCheck({ method: 'GET', client: { query }, logError });

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.text()).resolves.toBe('Unavailable');
    expect(logError).toHaveBeenCalledWith(
      'Health check failed',
      expect.objectContaining({
        name: 'Error',
        code: 'ECONNREFUSED',
        message: 'connect ECONNREFUSED postgres://everysub:[redacted]@db.internal:5432/everysub',
      }),
    );
  });

  it('fails with 503 when database connection acquisition hangs past the timeout', async () => {
    vi.useFakeTimers();

    let rejectQuery!: (error: Error) => void;
    const pendingQuery = new Promise<void>((_resolve, reject) => {
      rejectQuery = reject;
    });
    const query = vi.fn().mockReturnValue(pendingQuery);
    const logError = vi.fn();

    const responsePromise = handleHealthCheck({
      method: 'GET',
      timeoutMs: 250,
      client: { query },
      logError,
    });

    await vi.advanceTimersByTimeAsync(250);
    const response = await responsePromise;

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.text()).resolves.toBe('Unavailable');
    expect(logError).toHaveBeenCalledWith(
      'Health check failed',
      expect.objectContaining({
        name: 'Error',
        message: 'Health check timed out after 250ms',
      }),
    );

    // A late rejection from the hung connection must not surface as an unhandled rejection.
    rejectQuery(new Error('late connect error'));
    await Promise.resolve();
  });
});
