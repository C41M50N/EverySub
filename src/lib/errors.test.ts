import { describe, expect, it, vi } from 'vitest';

import { describeErrorForDiagnostics, describeErrorSafely, UserFacingError, withUserFacingErrors } from '@/lib/errors';

describe('withUserFacingErrors', () => {
  it('passes through user-facing messages', async () => {
    await expect(
      withUserFacingErrors('Fallback', async () => {
        throw new UserFacingError('Next invoice date must be today or later');
      }),
    ).rejects.toThrow('Next invoice date must be today or later');
  });

  it('replaces unexpected errors with the fallback message', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      withUserFacingErrors('Fallback', async () => {
        throw new Error('column "next_invoice_date" is of type date but expression is of type text');
      }),
    ).rejects.toThrow(/^Fallback$/);
    expect(consoleError).toHaveBeenCalledOnce();

    consoleError.mockRestore();
  });
});

describe('describeErrorSafely', () => {
  it('keeps the type and code but drops the message', () => {
    const error = Object.assign(new Error('Failing row contains (https://hooks.example.com/secret)'), {
      code: '23514',
    });

    expect(describeErrorSafely(error)).toBe('Error (23514)');
  });

  it('logs only the safe description when details are off', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      withUserFacingErrors(
        'Fallback',
        async () => {
          throw new Error('whsec_secret');
        },
        { logDetails: false },
      ),
    ).rejects.toThrow(/^Fallback$/);
    expect(consoleError).toHaveBeenCalledWith('Error');

    consoleError.mockRestore();
  });
});

describe('describeErrorForDiagnostics', () => {
  it('keeps error metadata and cause without copying nested payloads', () => {
    const cause = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    const error = Object.assign(new Error('Upstream request failed'), {
      code: 'ETIMEDOUT',
      status: 502,
      cause,
      payload: { secret: 'should-not-appear' },
    });

    const summary = describeErrorForDiagnostics(error);

    expect(summary).toEqual({
      name: 'Error',
      message: 'Upstream request failed',
      code: 'ETIMEDOUT',
      statusCode: 502,
      causeName: 'Error',
      causeCode: 'ECONNRESET',
    });
    expect('payload' in summary).toBe(false);
  });

  it('redacts tokens, API keys, and URL passwords and bounds long messages', () => {
    const error = new Error(
      `Bearer eyJhbGciOi.secret.token postgres://everysub:s3cr3t@db.internal:5432/everysub whsec_1234567890abcdef ${'x'.repeat(600)}`,
    );

    const summary = describeErrorForDiagnostics(error);

    expect(summary.message).toContain('Bearer [redacted]');
    expect(summary.message).toContain('postgres://everysub:[redacted]@db.internal:5432/everysub');
    expect(summary.message).not.toContain('s3cr3t');
    expect(summary.message).not.toContain('whsec_1234567890abcdef');
    expect(summary.message.length).toBe(501);
    expect(summary.message.endsWith('…')).toBe(true);
  });
});
