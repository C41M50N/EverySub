const MAX_DIAGNOSTIC_MESSAGE_LENGTH = 500;

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, replacement: '$1 [redacted]' },
  { pattern: /(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)[^/\s@]+@/gi, replacement: '$1[redacted]@' },
  { pattern: /\b(sk|pk|rk|key|tok|pat|ghp|gho|whsec)[-_][A-Za-z0-9._-]{8,}/gi, replacement: '[redacted]' },
  {
    pattern: /((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi,
    replacement: '$1[redacted]',
  },
];

export type ErrorDiagnosticSummary = {
  name: string;
  message: string;
  code?: string | number;
  statusCode?: number;
  causeName?: string;
  causeCode?: string | number;
};

// Server functions only serialize an error's message to the client, so the
// class can't be checked there. Server handlers use this type to decide which
// messages are safe to show and replace everything else with a fallback.
export class UserFacingError extends Error {}

/** The error's type and code, without a message that could carry data. */
export function describeErrorSafely(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Unknown error';
  }

  const code = 'code' in error && typeof error.code === 'string' ? ` (${error.code})` : '';

  return `${error.name}${code}`;
}

/**
 * Extracts bounded diagnostic fields from an error for server logs while
 * scrubbing obvious credentials (tokens, API keys, URL passwords) and dropping
 * nested payloads.
 */
export function describeErrorForDiagnostics(error: unknown): ErrorDiagnosticSummary {
  if (!(error instanceof Error)) {
    return {
      name: typeof error,
      message: redactDiagnosticText(String(error)),
    };
  }

  const summary: ErrorDiagnosticSummary = {
    name: error.name || 'Error',
    message: redactDiagnosticText(error.message),
  };

  const code = readCode(error);
  if (code !== undefined) {
    summary.code = code;
  }

  const statusCode = readStatusCode(error);
  if (statusCode !== undefined) {
    summary.statusCode = statusCode;
  }

  if (error.cause instanceof Error) {
    summary.causeName = error.cause.name || 'Error';
    const causeCode = readCode(error.cause);
    if (causeCode !== undefined) {
      summary.causeCode = causeCode;
    }
  }

  return summary;
}

function redactDiagnosticText(value: string): string {
  let sanitized = value.replace(/\s+/g, ' ').trim();

  for (const { pattern, replacement } of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }

  if (sanitized.length <= MAX_DIAGNOSTIC_MESSAGE_LENGTH) {
    return sanitized;
  }

  return `${sanitized.slice(0, MAX_DIAGNOSTIC_MESSAGE_LENGTH)}…`;
}

function readCode(error: object): string | number | undefined {
  if ('code' in error && (typeof error.code === 'string' || typeof error.code === 'number')) {
    return error.code;
  }

  return undefined;
}

function readStatusCode(error: object): number | undefined {
  if ('statusCode' in error && typeof error.statusCode === 'number') {
    return error.statusCode;
  }

  if ('status' in error && typeof error.status === 'number') {
    return error.status;
  }

  return undefined;
}

export async function withUserFacingErrors<T>(
  fallbackMessage: string,
  run: () => Promise<T>,
  // Database errors can quote row values, such as a webhook URL or secret.
  // Handlers touching secrets log only the error's type.
  options: { logDetails?: boolean } = {},
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof UserFacingError) {
      throw error;
    }

    console.error(options.logDetails === false ? describeErrorSafely(error) : error);
    throw new Error(fallbackMessage);
  }
}
