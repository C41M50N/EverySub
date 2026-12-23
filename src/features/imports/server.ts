import { and, eq, gt, or, sql } from 'drizzle-orm';

import { listMyCategories } from '@/features/categories/server';
import { getMyCollection } from '@/features/collections/server';
import type { ImportCandidate } from '@/features/imports/candidates';
import {
  classifyFileSelection,
  detectSmartImportMediaType,
  SMART_IMPORT_MAX_PAGES,
  TOO_MANY_PAGES_MESSAGE,
} from '@/features/imports/files';
import { countPages, UnreadableFileError } from '@/features/imports/pages';
import {
  getFailedRunUsage,
  isSmartImportConfigured,
  runSmartImportAgent,
  SMART_IMPORT_MODEL_ID,
  SMART_IMPORT_TIMEOUT_MS,
  type SmartImportAgentFile,
} from '@/features/imports/smart-import/agent';
import { candidatesFromAgentOutput } from '@/features/imports/smart-import/candidates';
import {
  DAILY_USAGE_WINDOW_MS,
  evaluateSmartImportUsage,
  getSmartImportUsageMessage,
  hasRunInProgress,
  MONTHLY_USAGE_WINDOW_MS,
  RUN_IN_PROGRESS_MESSAGE,
  type SmartImportUsage,
} from '@/features/imports/usage';
import { toDateKey } from '@/features/invoices/domain';
import { getPlanLimits, type PlanTier, type SmartImportPlanLimits } from '@/features/plans/config';
import { getUserPlan } from '@/features/plans/server';
import { db, type DbExecutor } from '@/lib/db';
import { aiUsageTable, type AiUsageStatus, type SmartImportUsageMetadata } from '@/lib/db/ai-usage-schema';
import { UserFacingError } from '@/lib/errors';

export type SmartImportStatus = {
  configured: boolean;
  usage: SmartImportUsage | null;
};

export type SmartImportResult = {
  candidates: ImportCandidate[];
};

export type SmartImportResponse =
  | { status: 'succeeded'; candidates: ImportCandidate[] }
  | { status: 'failed'; message: string };

const SMART_IMPORT_FAILED_MESSAGE = 'Smart import failed. Try again.';

async function listSmartImportRuns(executor: DbExecutor, userId: string, now: Date, limits: SmartImportPlanLimits) {
  if (limits.lifetimeSuccesses !== null) {
    return executor
      .select({ status: aiUsageTable.status, createdAt: aiUsageTable.createdAt })
      .from(aiUsageTable)
      .where(
        and(
          eq(aiUsageTable.userId, userId),
          eq(aiUsageTable.feature, 'smart_import'),
          or(
            eq(aiUsageTable.status, 'succeeded'),
            gt(aiUsageTable.createdAt, new Date(now.getTime() - DAILY_USAGE_WINDOW_MS)),
          ),
        ),
      );
  }

  return executor
    .select({ status: aiUsageTable.status, createdAt: aiUsageTable.createdAt })
    .from(aiUsageTable)
    .where(
      and(
        eq(aiUsageTable.userId, userId),
        eq(aiUsageTable.feature, 'smart_import'),
        gt(aiUsageTable.createdAt, new Date(now.getTime() - MONTHLY_USAGE_WINDOW_MS)),
      ),
    );
}

export async function getMySmartImportUsage(
  userId: string,
  options: { plan?: PlanTier; now?: Date } = {},
): Promise<SmartImportUsage> {
  const now = options.now ?? new Date();
  const plan = options.plan ?? (await getUserPlan(userId));
  const limits = getPlanLimits(plan).smartImport;
  const runs = await listSmartImportRuns(db, userId, now, limits);

  return evaluateSmartImportUsage(runs, now, limits);
}

export async function getMySmartImportStatus(
  userId: string,
  options: { plan?: PlanTier; now?: Date } = {},
): Promise<SmartImportStatus> {
  if (!isSmartImportConfigured()) {
    return { configured: false, usage: null };
  }

  return { configured: true, usage: await getMySmartImportUsage(userId, options) };
}

export async function startSmartImportRun(
  userId: string,
  metadata: SmartImportUsageMetadata,
  limits: SmartImportPlanLimits,
): Promise<string> {
  return db.transaction(async (tx) => {
    // Serialize per user and allow only one in-flight run so parallel requests can't all pass the success limit before any finishes.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ai_usage:smart_import:${userId}`}))`);

    const now = new Date();
    const runs = await listSmartImportRuns(tx, userId, now, limits);
    const usage = evaluateSmartImportUsage(runs, now, limits);

    if (usage.status !== 'available') {
      throw new UserFacingError(getSmartImportUsageMessage(usage, now) ?? SMART_IMPORT_FAILED_MESSAGE);
    }

    if (hasRunInProgress(runs, now)) {
      throw new UserFacingError(RUN_IN_PROGRESS_MESSAGE);
    }

    const [run] = await tx
      .insert(aiUsageTable)
      .values({ userId, feature: 'smart_import', metadata })
      .returning({ id: aiUsageTable.id });

    if (!run) {
      throw new Error('Failed to record smart import run');
    }

    return run.id;
  });
}

async function finishSmartImportRun(
  runId: string,
  status: Exclude<AiUsageStatus, 'started'>,
  metadata: SmartImportUsageMetadata,
) {
  await db.update(aiUsageTable).set({ status, completedAt: new Date(), metadata }).where(eq(aiUsageTable.id, runId));
}

async function readSmartImportFiles(files: File[]): Promise<{ files: SmartImportAgentFile[]; pageCount: number }> {
  const selection = classifyFileSelection(files);

  if (selection.path !== 'smart') {
    throw new UserFacingError(selection.path === 'invalid' ? selection.message : 'Upload PDFs or images.');
  }

  const agentFiles: SmartImportAgentFile[] = [];
  let pageCount = 0;

  for (const file of selection.files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mediaType = detectSmartImportMediaType(bytes);

    if (!mediaType) {
      throw new UserFacingError(`${file.name} isn’t a PDF, PNG, JPEG, or WebP file.`);
    }

    try {
      pageCount += await countPages({ name: file.name, mediaType, bytes });
    } catch (error) {
      if (error instanceof UnreadableFileError) {
        throw new UserFacingError(error.message);
      }

      throw error;
    }

    if (pageCount > SMART_IMPORT_MAX_PAGES) {
      throw new UserFacingError(TOO_MANY_PAGES_MESSAGE);
    }

    agentFiles.push({ mediaType, bytes });
  }

  return { files: agentFiles, pageCount };
}

function hasErrorNamed(error: unknown, name: string): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current.name === name) {
      return true;
    }
  }

  return false;
}

/** A short failure description for the usage row. Never includes agent output. */
function describeFailure(error: unknown): string {
  if (hasErrorNamed(error, 'TimeoutError')) {
    return `Timed out after ${SMART_IMPORT_TIMEOUT_MS / 1000}s`;
  }

  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

/** Never persist uploaded files or log file contents or agent output. */
export async function runMySmartImport(input: {
  userId: string;
  collectionId: string;
  files: File[];
  abortSignal: AbortSignal;
  plan?: PlanTier;
}): Promise<SmartImportResult> {
  const collection = await getMyCollection(input.userId, input.collectionId);

  if (!collection) {
    throw new Error('Collection not found');
  }

  if (!isSmartImportConfigured()) {
    throw new UserFacingError('Smart import isn’t configured.');
  }

  const plan = input.plan ?? (await getUserPlan(input.userId));
  const limits = getPlanLimits(plan).smartImport;

  // Files rejected here never reach the provider or count toward usage limits.
  const { files, pageCount } = await readSmartImportFiles(input.files);
  const categories = (await listMyCategories(input.userId, input.collectionId)).map((category) => category.name);

  const baseMetadata: SmartImportUsageMetadata = {
    modelId: SMART_IMPORT_MODEL_ID,
    fileCount: files.length,
    pageCount,
  };
  const runId = await startSmartImportRun(input.userId, baseMetadata, limits);
  const startedAt = Date.now();
  const today = toDateKey(new Date());

  try {
    const { data, metadata } = await runSmartImportAgent({
      files,
      categories,
      today,
      abortSignal: input.abortSignal,
    });
    const candidates = candidatesFromAgentOutput(data, { today, categories });

    await finishSmartImportRun(runId, 'succeeded', {
      ...baseMetadata,
      inputTokens: metadata.inputTokens,
      outputTokens: metadata.outputTokens,
      costUsd: metadata.totalCostUsd,
      durationMs: metadata.responseTimeMs,
      itemCount: candidates.length,
    });

    return { candidates };
  } catch (error) {
    const durationMs = Date.now() - startedAt;

    if (input.abortSignal.aborted) {
      await finishSmartImportRun(runId, 'cancelled', { ...baseMetadata, durationMs });
      throw new UserFacingError('Smart import was cancelled.');
    }

    console.log(`[LLM][smart-import] failed after ${(durationMs / 1000).toFixed(2)}s`);
    await finishSmartImportRun(runId, 'failed', {
      ...baseMetadata,
      ...getFailedRunUsage(error),
      durationMs,
      errorMessage: describeFailure(error),
    });

    throw new UserFacingError(
      hasErrorNamed(error, 'TimeoutError') ? 'Smart import took too long. Try again.' : SMART_IMPORT_FAILED_MESSAGE,
    );
  }
}
