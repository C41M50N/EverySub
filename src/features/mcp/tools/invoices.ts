import { type McpServer, requireScopes } from '@modelcontextprotocol/server';
import { addMonths, parseISO } from 'date-fns';
import { z } from 'zod';

import { listMyCollections } from '@/features/collections/server';
import { buildCategoryBreakdown } from '@/features/dashboard/domain';
import { projectInvoices, summarizeInvoices, toDateKey } from '@/features/invoices/domain';
import { listMyInvoices, summarizeMyInvoices } from '@/features/invoices/server';
import { assertMcpScope, type McpAuthContext } from '@/features/mcp/context';
import {
  centsToUsd,
  COST_SUMMARY_NOTE,
  DEFAULT_RECORDED_LIMIT,
  DEFAULT_UPCOMING_DAYS,
  MAX_RECORDED_LIMIT,
  MAX_UPCOMING_DAYS,
  PROJECTED_INVOICES_NOTE,
  RECORDED_INVOICES_NOTE,
  resolveCollectionMatch,
  resolveRecordedRange,
  resolveUpcomingRange,
  runMcpTool,
} from '@/features/mcp/format';
import { toLocalDateKey } from '@/features/notifications/time';
import { getUserTimeZone } from '@/features/notifications/user-time-zone';
import {
  buildMonthlyBreakdown,
  formatCurrencyFromCents,
  sumEffectiveMonthlyCents,
  sumEffectiveYearlyCents,
} from '@/features/subscriptions/cost';
import { listMySubscriptions } from '@/features/subscriptions/server';

const monthKeySchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM month format (for example, "2026-10").');

const isoDateSchema = z.iso.date({ error: 'Use YYYY-MM-DD date format.' });
const requireReadScope = requireScopes('subscriptions:read');

export function registerInvoiceTools(server: McpServer, ctx: McpAuthContext) {
  server.registerTool(
    'get_cost_summary',
    {
      title: 'Get cost summary',
      description:
        'Get effective monthly and yearly USD spending totals, active/inactive subscription counts, category breakdown, next upcoming renewal, and 12-month projected schedule for one collection or across all collections.',
      inputSchema: z.strictObject({
        collection: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Collection ID or name. Omit to summarize all collections.'),
      }),
      scopeChallenge: requireReadScope,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ collection }) =>
      runMcpTool('get_cost_summary', 'Failed to compute cost summary.', async () => {
        assertMcpScope(ctx, 'subscriptions:read');

        const now = ctx.now?.() ?? new Date();
        const [collections, timeZone] = await Promise.all([listMyCollections(ctx.userId), getUserTimeZone(ctx.userId)]);
        const matchedCollection = collection ? resolveCollectionMatch(collections, collection) : null;
        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));
        const subscriptions = await listMySubscriptions(
          ctx.userId,
          matchedCollection ? { collectionId: matchedCollection.id } : undefined,
        );

        const active = subscriptions.filter((row) => row.status === 'active');
        const inactiveCount = subscriptions.length - active.length;
        const monthlyCents = Math.round(sumEffectiveMonthlyCents(active));
        const yearlyCents = Math.round(sumEffectiveYearlyCents(active));
        const today = toLocalDateKey(now, timeZone);
        const localTodayDate = parseISO(today);
        const collectionIdBySubId = new Map(active.map((sub) => [sub.id, sub.collectionId]));
        const [nextProjected] = projectInvoices(active, {
          startDate: today,
          endDate: toDateKey(addMonths(localTodayDate, 24)),
        });

        const categoryBreakdown = buildCategoryBreakdown(active).map((entry) => {
          const entryMonthlyCents = Math.round(entry.monthlyCents);

          return {
            category: entry.category,
            subscriptionCount: entry.count,
            effectiveMonthlyCents: entryMonthlyCents,
            effectiveMonthlyUsd: centsToUsd(entryMonthlyCents),
            effectiveMonthlyFormatted: formatCurrencyFromCents(entryMonthlyCents),
            sharePercent: Math.round(entry.share * 1000) / 10,
          };
        });
        const projectedByMonth = buildMonthlyBreakdown(active, localTodayDate, 12).map((entry) => ({
          month: entry.monthKey,
          label: entry.label,
          projectedCents: entry.totalCents,
          projectedUsd: centsToUsd(entry.totalCents),
          projectedFormatted: formatCurrencyFromCents(entry.totalCents),
        }));

        const nextCollectionId = nextProjected ? (collectionIdBySubId.get(nextProjected.subscriptionId) ?? null) : null;

        return {
          scope: matchedCollection
            ? { kind: 'collection' as const, id: matchedCollection.id, name: matchedCollection.name }
            : { kind: 'all' as const, collectionCount: collections.length },
          asOfDate: today,
          timeZone,
          activeSubscriptionCount: active.length,
          inactiveSubscriptionCount: inactiveCount,
          effectiveMonthlyCents: monthlyCents,
          effectiveMonthlyUsd: centsToUsd(monthlyCents),
          effectiveMonthlyFormatted: formatCurrencyFromCents(monthlyCents),
          effectiveYearlyCents: yearlyCents,
          effectiveYearlyUsd: centsToUsd(yearlyCents),
          effectiveYearlyFormatted: formatCurrencyFromCents(yearlyCents),
          nextRenewal: nextProjected
            ? {
                subscriptionId: nextProjected.subscriptionId,
                name: nextProjected.name,
                collectionId: nextCollectionId,
                collectionName: nextCollectionId ? (collectionNameById.get(nextCollectionId) ?? null) : null,
                date: nextProjected.date,
                amountCents: nextProjected.amount,
                amountUsd: centsToUsd(nextProjected.amount),
                amountFormatted: formatCurrencyFromCents(nextProjected.amount),
                frequency: nextProjected.frequency,
              }
            : null,
          categoryBreakdown,
          projectedByMonth,
          note: COST_SUMMARY_NOTE,
        };
      }),
  );

  server.registerTool(
    'list_upcoming_invoices',
    {
      title: 'List upcoming invoices',
      description:
        'List projected upcoming renewal charges for the next N days (default 30) or for a specific current/future month (YYYY-MM, up to 24 months ahead). Optionally filter by collection (ID or name).',
      inputSchema: z.strictObject({
        days: z
          .number()
          .int()
          .min(1)
          .max(MAX_UPCOMING_DAYS)
          .optional()
          .describe(
            `Number of days from today to project (1-${MAX_UPCOMING_DAYS}, default ${DEFAULT_UPCOMING_DAYS}). Do not combine with "month".`,
          ),
        month: monthKeySchema
          .optional()
          .describe(
            'Current or future month to project in YYYY-MM format (up to 24 months ahead). Do not combine with "days".',
          ),
        collection: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Collection ID or name. Omit to include all collections.'),
      }),
      scopeChallenge: requireReadScope,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ days, month, collection }) =>
      runMcpTool('list_upcoming_invoices', 'Failed to list upcoming invoices.', async () => {
        assertMcpScope(ctx, 'subscriptions:read');

        const now = ctx.now?.() ?? new Date();
        const [collections, timeZone] = await Promise.all([listMyCollections(ctx.userId), getUserTimeZone(ctx.userId)]);
        const today = toLocalDateKey(now, timeZone);
        const range = resolveUpcomingRange({ today, days, month });
        const matchedCollection = collection ? resolveCollectionMatch(collections, collection) : null;
        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));

        const activeSubscriptions = await listMySubscriptions(ctx.userId, {
          collectionId: matchedCollection?.id,
          status: 'active',
        });
        const collectionIdBySubId = new Map(activeSubscriptions.map((sub) => [sub.id, sub.collectionId]));

        const projected = projectInvoices(activeSubscriptions, {
          startDate: range.startDate,
          endDate: range.endDate,
        });
        const summary = summarizeInvoices(projected);

        return {
          range: {
            startDate: range.startDate,
            endDate: range.endDateInclusive,
          },
          timeZone,
          count: summary.count,
          totalCents: summary.totalCents,
          totalUsd: centsToUsd(summary.totalCents),
          totalFormatted: formatCurrencyFromCents(summary.totalCents),
          invoices: projected.map((invoice) => {
            const collectionId = collectionIdBySubId.get(invoice.subscriptionId) ?? null;

            return {
              subscriptionId: invoice.subscriptionId,
              name: invoice.name,
              collectionId,
              collectionName: collectionId ? (collectionNameById.get(collectionId) ?? null) : null,
              category: invoice.category,
              date: invoice.date,
              amountCents: invoice.amount,
              amountUsd: centsToUsd(invoice.amount),
              amountFormatted: formatCurrencyFromCents(invoice.amount),
              frequency: invoice.frequency,
              kind: invoice.kind,
            };
          }),
          note: PROJECTED_INVOICES_NOTE,
        };
      }),
  );

  server.registerTool(
    'list_recorded_invoices',
    {
      title: 'List recorded invoices',
      description:
        'List recorded invoice schedule snapshots for a month (YYYY-MM) or inclusive date range (startDate/endDate), optionally filtered by collection or subscriptionId.',
      inputSchema: z.strictObject({
        month: monthKeySchema
          .optional()
          .describe('Specific month in YYYY-MM format. Do not combine with startDate or endDate.'),
        startDate: isoDateSchema.optional().describe('Inclusive start date (YYYY-MM-DD).'),
        endDate: isoDateSchema.optional().describe('Inclusive end date (YYYY-MM-DD).'),
        collection: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Collection ID or name. Omit to include all collections.'),
        subscriptionId: z.string().trim().min(1).optional().describe('Filter to a single subscription ID.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_RECORDED_LIMIT)
          .default(DEFAULT_RECORDED_LIMIT)
          .describe(
            `Maximum number of recorded invoices to return (1-${MAX_RECORDED_LIMIT}, default ${DEFAULT_RECORDED_LIMIT}).`,
          ),
      }),
      scopeChallenge: requireReadScope,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ month, startDate, endDate, collection, subscriptionId, limit }) =>
      runMcpTool('list_recorded_invoices', 'Failed to list recorded invoices.', async () => {
        assertMcpScope(ctx, 'subscriptions:read');

        const range = resolveRecordedRange({ month, startDate, endDate });
        const collections = await listMyCollections(ctx.userId);
        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));
        const matchedCollection = collection ? resolveCollectionMatch(collections, collection) : null;
        const filter = {
          collectionId: matchedCollection?.id,
          subscriptionId,
          startDate: range.startDate,
          endDate: range.endDateExclusive,
        };

        // Fetch one extra row to detect truncation without a second query on small pages.
        const rows = await listMyInvoices(ctx.userId, { ...filter, limit: limit + 1 });
        const truncated = rows.length > limit;
        const page = truncated ? rows.slice(0, limit) : rows;
        const fullSummary = truncated
          ? await summarizeMyInvoices(ctx.userId, filter)
          : {
              count: page.length,
              totalCents: page.reduce((sum, row) => sum + row.amount, 0),
            };

        return {
          count: page.length,
          totalMatchingCount: fullSummary.count,
          truncated,
          totalCents: fullSummary.totalCents,
          totalUsd: centsToUsd(fullSummary.totalCents),
          totalFormatted: formatCurrencyFromCents(fullSummary.totalCents),
          invoices: page.map((row) => ({
            id: row.id,
            subscriptionId: row.subscriptionId,
            name: row.name,
            collectionId: row.collectionId,
            collectionName: collectionNameById.get(row.collectionId) ?? null,
            category: row.category,
            date: row.invoiceDate,
            amountCents: row.amount,
            amountUsd: centsToUsd(row.amount),
            amountFormatted: formatCurrencyFromCents(row.amount),
            kind: 'recorded' as const,
          })),
          note: RECORDED_INVOICES_NOTE,
        };
      }),
  );
}
