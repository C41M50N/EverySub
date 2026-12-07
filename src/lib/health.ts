import { db } from '@/lib/db';
import { describeErrorForDiagnostics, type ErrorDiagnosticSummary } from '@/lib/errors';

const HEALTH_CHECK_TIMEOUT_MS = 5_000;

const HEALTH_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'text/plain; charset=utf-8',
} as const;

type HealthQueryConfig = {
  text: string;
  query_timeout: number;
};

type HealthQueryClient = {
  query: (config: HealthQueryConfig) => Promise<unknown>;
};

type HandleHealthCheckOptions = {
  method?: 'GET' | 'HEAD';
  timeoutMs?: number;
  client?: HealthQueryClient;
  logError?: (message: string, details: ErrorDiagnosticSummary) => void;
};

const defaultClient: HealthQueryClient = {
  query: (config) => db.$client.query(config),
};

function defaultLogError(message: string, details: ErrorDiagnosticSummary) {
  console.error(message, details);
}

/**
 * Probes Postgres within a hard timeout.
 *
 * `query_timeout` cancels a stalled query after connection checkout (which lets
 * `pg-pool` destroy the timed-out client). The outer timer also bounds
 * `pool.connect()`, which defaults to no timeout when the database is
 * unreachable or the pool is saturated.
 */
async function pingDatabase(client: HealthQueryClient, timeoutMs: number): Promise<void> {
  const query: HealthQueryConfig = { text: 'SELECT 1', query_timeout: timeoutMs };
  const queryPromise = Promise.resolve().then(() => client.query(query));
  // Avoid an unhandled rejection if the outer timer wins before a stalled connect rejects.
  queryPromise.catch(() => {});

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Health check timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    await Promise.race([queryPromise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

function buildHealthResponse(ok: boolean, method: 'GET' | 'HEAD'): Response {
  const status = ok ? 200 : 503;

  if (method === 'HEAD') {
    return new Response(null, { status, headers: HEALTH_HEADERS });
  }

  return new Response(ok ? 'OK' : 'Unavailable', { status, headers: HEALTH_HEADERS });
}

export async function handleHealthCheck(options: HandleHealthCheckOptions = {}): Promise<Response> {
  const {
    method = 'GET',
    timeoutMs = HEALTH_CHECK_TIMEOUT_MS,
    client = defaultClient,
    logError = defaultLogError,
  } = options;

  try {
    await pingDatabase(client, timeoutMs);
    return buildHealthResponse(true, method);
  } catch (error) {
    logError('Health check failed', describeErrorForDiagnostics(error));
    return buildHealthResponse(false, method);
  }
}
