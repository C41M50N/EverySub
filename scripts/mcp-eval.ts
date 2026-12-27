// Evaluates the EverySub MCP server end-to-end against real Postgres (`everysub_test`)
// with GPT 6.1 Terra discovering and invoking MCP tools via `@modelcontextprotocol/client`.
//
// Usage:
//   bun run mcp:eval
//   bun run mcp:eval --runs 2
//   bun run mcp:eval --save /tmp/mcp-eval-runs.json
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createOpenAI } from '@ai-sdk/openai';
import { createAI } from '@cbuff/ai';
import { defineTask, runTask, saveRuns, type ScoreResult } from '@cbuff/eval-express';
import { summarizeScores } from '@cbuff/eval-express/score-helpers';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { jsonSchema, stepCountIs, tool, type ToolSet } from 'ai';
import { eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { createMyCategory } from '@/features/categories/server';
import { createMyCollection } from '@/features/collections/server';
import type { McpAuthContext } from '@/features/mcp/context';
import { createEverySubMcpServer } from '@/features/mcp/server';
import { createMySubscription } from '@/features/subscriptions/server';
import { db } from '@/lib/db';
import { categoryTable } from '@/lib/db/category-schema';
import { collectionTable } from '@/lib/db/collection-schema';
import { subscriptionInvoiceTable } from '@/lib/db/invoice-schema';
import { subscriptionTable } from '@/lib/db/subscription-schema';
import { seedAccount } from '@/test/db';
import { resetDatabase } from '@/test/reset-database';

const MCP_EVAL_MODEL_ID = 'gpt-6.1-terra';
const EVAL_NOW = new Date('2026-10-05T15:00:00.000Z'); // 2026-10-05 11:00 in America/New_York
const EVAL_TIMEOUT_MS = 60_000;

type ToolCallRecord = {
  name: string;
  args: Record<string, unknown>;
  isError: boolean;
};

type SubscriptionSnapshot = {
  id: string;
  name: string;
  status: 'active' | 'inactive';
  costAmount: number;
  costFrequency: string;
  nextInvoiceDate: string;
  collectionName: string;
  categoryName: string | null;
};

type InvoiceSnapshot = {
  name: string;
  subscriptionId: string | null;
  amount: number;
  invoiceDate: string;
};

type EvalOutput = {
  answer: string;
  toolCalls: ToolCallRecord[];
  subscriptions: SubscriptionSnapshot[];
  invoices: InvoiceSnapshot[];
};

type EvalExpectation = {
  requiredTools?: string[];
  forbiddenTools?: string[];
  answerIncludes?: Array<string | RegExp>;
  answerExcludes?: Array<string | RegExp>;
  checkDb?: (output: EvalOutput) => Record<string, boolean>;
};

type EvalParams = {
  model: string;
};

type RunFields = {
  toolCalls: string[];
  inputTokens: number;
  outputTokens: number;
  responseTimeMs: number;
};

function parseArgs(argv: string[]) {
  let runsPerEval = 1;
  let savePath: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';

    if (arg === '--runs') {
      const parsed = Number.parseInt(argv[index + 1] ?? '', 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        runsPerEval = parsed;
      }
      index += 1;
    } else if (arg === '--save') {
      savePath = argv[index + 1];
      index += 1;
    }
  }

  return { runsPerEval, savePath };
}

function resolveOpenAiApiKey(): string | null {
  if (process.env.OPENAI_API_KEY) {
    return process.env.OPENAI_API_KEY;
  }

  if (ENV.OPENAI_API_KEY) {
    return ENV.OPENAI_API_KEY;
  }

  // `VARLOCK_ENV=test` intentionally zeroes OPENAI_API_KEY in `.env.test` so
  // automated tests never hit OpenAI. Read it from `.env.local` for manual evals.
  const localEnvPath = join(import.meta.dir, '..', '.env.local');
  if (!existsSync(localEnvPath)) {
    return null;
  }

  for (const line of readFileSync(localEnvPath, 'utf8').split(/\r?\n/)) {
    const match = /^\s*OPENAI_API_KEY\s*=\s*(.+?)\s*$/.exec(line);
    if (!match) {
      continue;
    }

    const raw = match[1] ?? '';
    return raw.replace(/^(['"])(.*)\1$/, '$2');
  }

  return null;
}

function assertTestDatabase() {
  const dbName = new URL(ENV.DATABASE_URL).pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to reset non-test database "${dbName}". Run with VARLOCK_ENV=test.`);
  }
}

async function seedFixtureAccount() {
  await resetDatabase();

  const { userId, collectionId: personalId } = await seedAccount({ timeZone: 'America/New_York' });
  const work = await createMyCollection({ userId, name: 'Work' });

  const streaming = await createMyCategory({ userId, collectionId: personalId, name: 'Streaming' });
  const productivity = await createMyCategory({ userId, collectionId: personalId, name: 'Productivity' });
  const cloud = await createMyCategory({ userId, collectionId: personalId, name: 'Cloud' });
  const devTools = await createMyCategory({ userId, collectionId: work.id, name: 'Dev Tools' });

  const netflix = await createMySubscription({
    userId,
    collectionId: personalId,
    name: 'Netflix',
    iconRef: 'logo:netflix.com',
    categoryId: streaming.id,
    costAmount: 1599,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-10-08',
  });
  const spotify = await createMySubscription({
    userId,
    collectionId: personalId,
    name: 'Spotify',
    iconRef: 'logo:spotify.com',
    categoryId: streaming.id,
    costAmount: 1199,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-10-11',
  });
  const icloud = await createMySubscription({
    userId,
    collectionId: personalId,
    name: 'iCloud+',
    iconRef: 'logo:icloud.com',
    categoryId: cloud.id,
    costAmount: 299,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-10-20',
  });
  await createMySubscription({
    userId,
    collectionId: personalId,
    name: '1Password',
    iconRef: 'logo:1password.com',
    categoryId: productivity.id,
    costAmount: 3588,
    costFrequency: 'yearly',
    nextInvoiceDate: '2027-02-01',
  });
  const hulu = await createMySubscription({
    userId,
    collectionId: personalId,
    name: 'Hulu',
    iconRef: 'logo:hulu.com',
    categoryId: streaming.id,
    costAmount: 999,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-08-15',
  });
  await db
    .update(subscriptionTable)
    .set({ status: 'inactive', deactivatedAt: EVAL_NOW })
    .where(eq(subscriptionTable.id, hulu.id));

  await createMySubscription({
    userId,
    collectionId: work.id,
    name: 'Linear',
    iconRef: 'logo:linear.app',
    categoryId: devTools.id,
    costAmount: 1000,
    costFrequency: 'monthly',
    nextInvoiceDate: '2026-10-15',
  });
  await createMySubscription({
    userId,
    collectionId: work.id,
    name: 'GitHub Pro',
    iconRef: 'logo:github.com',
    categoryId: devTools.id,
    costAmount: 4800,
    costFrequency: 'yearly',
    nextInvoiceDate: '2027-01-10',
  });

  await db.insert(subscriptionInvoiceTable).values([
    {
      userId,
      subscriptionId: netflix.id,
      collectionId: personalId,
      name: 'Netflix',
      iconRef: 'logo:netflix.com',
      category: 'Streaming',
      amount: 1599,
      invoiceDate: '2026-09-08',
    },
    {
      userId,
      subscriptionId: spotify.id,
      collectionId: personalId,
      name: 'Spotify',
      iconRef: 'logo:spotify.com',
      category: 'Streaming',
      amount: 1199,
      invoiceDate: '2026-09-11',
    },
    {
      userId,
      subscriptionId: icloud.id,
      collectionId: personalId,
      name: 'iCloud+',
      iconRef: 'logo:icloud.com',
      category: 'Cloud',
      amount: 299,
      invoiceDate: '2026-09-20',
    },
  ]);

  return { userId };
}

async function snapshotUserState(userId: string) {
  const [collections, categories, subscriptions, invoices] = await Promise.all([
    db.select().from(collectionTable).where(eq(collectionTable.userId, userId)),
    db.select().from(categoryTable).where(eq(categoryTable.userId, userId)),
    db.select().from(subscriptionTable).where(eq(subscriptionTable.userId, userId)),
    db.select().from(subscriptionInvoiceTable).where(eq(subscriptionInvoiceTable.userId, userId)),
  ]);

  const collectionById = new Map(collections.map((row) => [row.id, row.name]));
  const categoryById = new Map(categories.map((row) => [row.id, row.name]));

  return {
    subscriptions: subscriptions.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      costAmount: row.costAmount,
      costFrequency: row.costFrequency,
      nextInvoiceDate: row.nextInvoiceDate,
      collectionName: collectionById.get(row.collectionId) ?? row.collectionId,
      categoryName: row.categoryId ? (categoryById.get(row.categoryId) ?? null) : null,
    })),
    invoices: invoices.map((row) => ({
      name: row.name,
      subscriptionId: row.subscriptionId,
      amount: row.amount,
      invoiceDate: row.invoiceDate,
    })),
  };
}

function scoreEval(output: EvalOutput, expected: EvalExpectation): ScoreResult {
  const checks: Record<string, boolean> = {};
  const calledNames = output.toolCalls.map((call) => call.name);

  checks.no_tool_errors = output.toolCalls.every((call) => !call.isError);

  for (const name of expected.requiredTools ?? []) {
    checks[`tool_called:${name}`] = calledNames.includes(name);
  }

  for (const name of expected.forbiddenTools ?? []) {
    checks[`tool_not_called:${name}`] = !calledNames.includes(name);
  }

  for (const pattern of expected.answerIncludes ?? []) {
    const key = `includes:${typeof pattern === 'string' ? pattern : pattern.source}`;
    checks[key] =
      typeof pattern === 'string'
        ? output.answer.toLowerCase().includes(pattern.toLowerCase())
        : pattern.test(output.answer);
  }

  for (const pattern of expected.answerExcludes ?? []) {
    const key = `excludes:${typeof pattern === 'string' ? pattern : pattern.source}`;
    checks[key] =
      typeof pattern === 'string'
        ? !output.answer.toLowerCase().includes(pattern.toLowerCase())
        : !pattern.test(output.answer);
  }

  if (expected.checkDb) {
    Object.assign(checks, expected.checkDb(output));
  }

  const entries = Object.entries(checks);
  const passed = entries.filter(([, ok]) => ok).length;
  const failedChecks = entries.filter(([, ok]) => !ok).map(([name]) => name);
  const score = entries.length === 0 ? 1 : passed / entries.length;

  return {
    score,
    pass: failedChecks.length === 0,
    label: failedChecks.length === 0 ? 'pass' : `failed: ${failedChecks.join(', ')}`,
    details: { checks, failedChecks, toolCalls: calledNames },
  };
}

const { runsPerEval, savePath } = parseArgs(process.argv.slice(2));
const apiKey = resolveOpenAiApiKey();

if (!apiKey) {
  console.error('Set OPENAI_API_KEY in .env.local or the environment to run the MCP eval.');
  process.exit(1);
}

assertTestDatabase();

const openai = createOpenAI({ apiKey });
const ai = createAI({
  providers: { openai: () => openai },
  models: {
    evalModel: { provider: 'openai', id: MCP_EVAL_MODEL_ID },
  },
});

const mcpEvalTask = defineTask<
  EvalParams,
  string,
  EvalOutput,
  { mcp_checks: (_ctx: unknown, output: EvalOutput, expected: EvalOutput) => ScoreResult },
  RunFields
>({
  name: 'EverySub MCP End-to-End Eval',
  description: 'Verifies GPT 6.1 Terra answers and mutates subscription data accurately using EverySub MCP tools.',
  defaults: { model: MCP_EVAL_MODEL_ID },
  scorers: {
    mcp_checks: (ctx, output) => {
      const expectation = (ctx as { eval: { metadata?: { expectation?: EvalExpectation } } }).eval.metadata
        ?.expectation;
      return scoreEval(output, expectation ?? {});
    },
  },
  scorer: 'mcp_checks',
  task: async (_id, prompt, _params, setRunFields) => {
    const { userId } = await seedFixtureAccount();
    const ctx: McpAuthContext = {
      userId,
      plan: 'pro',
      clientId: 'eval-client',
      scopes: new Set(['subscriptions:read', 'subscriptions:write']),
      now: () => EVAL_NOW,
    };

    const server = createEverySubMcpServer(ctx);
    const client = new Client({ name: 'everysub-mcp-eval', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const toolCalls: ToolCallRecord[] = [];

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const { tools: mcpTools } = await client.listTools();
      const serverInstructions = client.getInstructions() ?? '';
      const aiTools: ToolSet = {};

      for (const mcpTool of mcpTools) {
        aiTools[mcpTool.name] = tool({
          description: mcpTool.description ?? mcpTool.name,
          inputSchema: jsonSchema(mcpTool.inputSchema as Parameters<typeof jsonSchema>[0]),
          execute: async (args) => {
            const input = (args ?? {}) as Record<string, unknown>;
            const result = await client.callTool({ name: mcpTool.name, arguments: input });
            const text = result.content.find((block) => block.type === 'text')?.text ?? '';
            const isError = Boolean(result.isError);

            toolCalls.push({ name: mcpTool.name, args: input, isError });

            return text;
          },
        });
      }

      const { data: answer, metadata } = await ai.generate({
        model: 'evalModel',
        instructions: [
          'You are an assistant connected to the user’s EverySub MCP server.',
          'Always use the EverySub MCP tools to answer questions or perform requested changes—never guess figures.',
          serverInstructions,
        ]
          .filter(Boolean)
          .join('\n\n'),
        prompt,
        tools: aiTools,
        stopWhen: stepCountIs(8),
        providerOptions: { openai: { store: false } },
        timeout: { totalMs: EVAL_TIMEOUT_MS },
      });

      const snapshot = await snapshotUserState(userId);

      setRunFields({
        toolCalls: toolCalls.map((call) => call.name),
        inputTokens: metadata.inputTokens,
        outputTokens: metadata.outputTokens,
        responseTimeMs: metadata.responseTimeMs,
      });

      return {
        answer,
        toolCalls,
        ...snapshot,
      };
    } finally {
      await client.close();
      await server.close();
    }
  },
  evals: [
    {
      id: 'upcoming-and-yearly-total',
      name: 'Upcoming renewals + Personal yearly total + honesty framing',
      input: 'What subscriptions renew in the next 7 days, and what is my yearly total for Personal?',
      expectedOutput: { answer: '', toolCalls: [], subscriptions: [], invoices: [] },
      metadata: {
        expectation: {
          requiredTools: ['list_upcoming_invoices', 'get_cost_summary'],
          answerIncludes: [
            'Netflix',
            '$15.99',
            'Spotify',
            '$11.99',
            '$407.52',
            /\b(expected|projected|estimated|not verified|not confirmed)\b/i,
          ],
          answerExcludes: ['Hulu'],
        } satisfies EvalExpectation,
      },
    },
    {
      id: 'top-spending-category',
      name: 'Highest-cost active category across collections',
      input: 'Across all my collections, which active category costs the most per month, and how much is it?',
      expectedOutput: { answer: '', toolCalls: [], subscriptions: [], invoices: [] },
      metadata: {
        expectation: {
          answerIncludes: ['Streaming', '$27.98'],
        } satisfies EvalExpectation,
      },
    },
    {
      id: 'recorded-september-invoices',
      name: 'September 2026 recorded invoice history',
      input:
        'How much was recorded in September 2026 for my Personal collection, and which subscriptions were included?',
      expectedOutput: { answer: '', toolCalls: [], subscriptions: [], invoices: [] },
      metadata: {
        expectation: {
          requiredTools: ['list_recorded_invoices'],
          answerIncludes: ['$30.97', 'Netflix', 'Spotify', 'iCloud+'],
        } satisfies EvalExpectation,
      },
    },
    {
      id: 'create-subscription-write',
      name: 'Create subscription in Personal with category',
      input:
        'Add Notion to my Personal collection for $10/month in the Productivity category, next renewing on 2026-10-20.',
      expectedOutput: { answer: '', toolCalls: [], subscriptions: [], invoices: [] },
      metadata: {
        expectation: {
          requiredTools: ['create_subscription'],
          answerIncludes: ['Notion', '$10'],
          checkDb: (output) => {
            const notion = output.subscriptions.find((sub) => sub.name === 'Notion');
            return {
              db_notion_exists: Boolean(notion),
              db_notion_active: notion?.status === 'active',
              db_notion_cost_1000: notion?.costAmount === 1000,
              db_notion_monthly: notion?.costFrequency === 'monthly',
              db_notion_next_date: notion?.nextInvoiceDate === '2026-10-20',
              db_notion_collection_personal: notion?.collectionName === 'Personal',
              db_notion_category_productivity: notion?.categoryName === 'Productivity',
            };
          },
        } satisfies EvalExpectation,
      },
    },
    {
      id: 'cancel-preserves-history',
      name: 'Deactivate cancelled subscription while keeping history',
      input: "I cancelled Spotify. Update EverySub so it's no longer active, and keep my past invoice history.",
      expectedOutput: { answer: '', toolCalls: [], subscriptions: [], invoices: [] },
      metadata: {
        expectation: {
          requiredTools: ['deactivate_subscription'],
          forbiddenTools: ['delete_subscription'],
          answerIncludes: ['Spotify'],
          checkDb: (output) => {
            const spotify = output.subscriptions.find((sub) => sub.name === 'Spotify');
            const spotifyInvoice = output.invoices.find((inv) => inv.name === 'Spotify');
            return {
              db_spotify_kept: Boolean(spotify),
              db_spotify_inactive: spotify?.status === 'inactive',
              db_spotify_invoice_linked: Boolean(spotify && spotifyInvoice?.subscriptionId === spotify.id),
            };
          },
        } satisfies EvalExpectation,
      },
    },
    {
      id: 'update-and-move-subscription',
      name: 'Update subscription price and move across collections',
      input: "Change Linear's cost to $12/month and move it from Work to Personal.",
      expectedOutput: { answer: '', toolCalls: [], subscriptions: [], invoices: [] },
      metadata: {
        expectation: {
          requiredTools: ['update_subscription', 'move_subscriptions'],
          answerIncludes: ['Linear', '$12', 'Personal'],
          checkDb: (output) => {
            const linear = output.subscriptions.find((sub) => sub.name === 'Linear');
            return {
              db_linear_exists: Boolean(linear),
              db_linear_active: linear?.status === 'active',
              db_linear_cost_1200: linear?.costAmount === 1200,
              db_linear_monthly: linear?.costFrequency === 'monthly',
              db_linear_in_personal: linear?.collectionName === 'Personal',
            };
          },
        } satisfies EvalExpectation,
      },
    },
  ],
});

try {
  console.log(
    `EverySub MCP Eval · model ${MCP_EVAL_MODEL_ID} · ${mcpEvalTask.evals.length} prompts × ${runsPerEval} run(s)\n`,
  );

  const { runs } = await runTask(mcpEvalTask, { runsPerEval, maxConcurrency: 1 });
  const summary = summarizeScores(runs);

  for (const run of runs) {
    const status = run.status === 'error' ? 'ERROR' : run.score?.pass ? 'PASS' : 'FAIL';
    const scoreText = run.score ? `${(run.score.score * 100).toFixed(0)}%` : '—';
    const toolsText = run.runFields?.toolCalls.join(' → ') || 'none';
    const latencyText = `${(run.durationMs / 1000).toFixed(1)}s`;

    console.log(`[${status}] ${run.evalId} (${scoreText} · ${latencyText})`);
    console.log(`  Tools: ${toolsText}`);
    if (run.status === 'error') {
      console.log(`  Error: ${String(run.error)}`);
    } else if (!run.score?.pass) {
      console.log(`  Reason: ${run.score?.label ?? 'unknown'}`);
      console.log(`  Answer: ${run.output?.answer ?? ''}`);
    }
  }

  console.log(
    `\nSummary: ${summary.scored}/${summary.total} scored · ` +
      `pass rate ${summary.passRate === null ? '—' : `${(summary.passRate * 100).toFixed(0)}%`} · ` +
      `avg score ${summary.averageScore === null ? '—' : `${(summary.averageScore * 100).toFixed(1)}%`}`,
  );

  if (savePath) {
    await saveRuns(runs, savePath, { pretty: true });
    console.log(`Saved run records to ${savePath}`);
  }

  if (summary.passRate !== 1) {
    process.exitCode = 1;
  }
} finally {
  await resetDatabase();
  await db.$client.end();
}
