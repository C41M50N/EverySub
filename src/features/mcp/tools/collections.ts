import { type McpServer, requireScopes } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { listMyCategories } from '@/features/categories/server';
import { collectionNameSchema } from '@/features/collections/schema';
import { createMyCollection, listMyCollections, renameMyCollection } from '@/features/collections/server';
import { assertMcpScope, type McpAuthContext } from '@/features/mcp/context';
import { centsToUsd, COST_SUMMARY_NOTE, resolveCollectionMatch, runMcpTool } from '@/features/mcp/format';
import {
  formatCurrencyFromCents,
  sumEffectiveMonthlyCents,
  sumEffectiveYearlyCents,
} from '@/features/subscriptions/cost';
import { listMySubscriptions } from '@/features/subscriptions/server';

const requireReadScope = requireScopes('subscriptions:read');
const requireWriteScope = requireScopes('subscriptions:write');

export function registerCollectionTools(server: McpServer, ctx: McpAuthContext) {
  server.registerTool(
    'list_collections',
    {
      title: 'List collections',
      description:
        'List all EverySub collections with active/inactive subscription counts and effective monthly and yearly USD spending totals.',
      inputSchema: z.strictObject({}),
      scopeChallenge: requireReadScope,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () =>
      runMcpTool('list_collections', 'Failed to list collections.', async () => {
        assertMcpScope(ctx, 'subscriptions:read');

        const [collections, subscriptions] = await Promise.all([
          listMyCollections(ctx.userId),
          listMySubscriptions(ctx.userId),
        ]);

        const byCollection = new Map<string, typeof subscriptions>();

        for (const subscription of subscriptions) {
          const list = byCollection.get(subscription.collectionId) ?? [];
          list.push(subscription);
          byCollection.set(subscription.collectionId, list);
        }

        const items = collections.map((collection) => {
          const rows = byCollection.get(collection.id) ?? [];
          const active = rows.filter((row) => row.status === 'active');
          const inactiveCount = rows.length - active.length;
          const monthlyCents = Math.round(sumEffectiveMonthlyCents(active));
          const yearlyCents = Math.round(sumEffectiveYearlyCents(active));

          return {
            id: collection.id,
            name: collection.name,
            activeSubscriptionCount: active.length,
            inactiveSubscriptionCount: inactiveCount,
            effectiveMonthlyCents: monthlyCents,
            effectiveMonthlyUsd: centsToUsd(monthlyCents),
            effectiveMonthlyFormatted: formatCurrencyFromCents(monthlyCents),
            effectiveYearlyCents: yearlyCents,
            effectiveYearlyUsd: centsToUsd(yearlyCents),
            effectiveYearlyFormatted: formatCurrencyFromCents(yearlyCents),
          };
        });

        const allActive = subscriptions.filter((row) => row.status === 'active');
        const totalMonthlyCents = Math.round(sumEffectiveMonthlyCents(allActive));
        const totalYearlyCents = Math.round(sumEffectiveYearlyCents(allActive));

        return {
          collectionCount: items.length,
          collections: items,
          totals: {
            activeSubscriptionCount: allActive.length,
            inactiveSubscriptionCount: subscriptions.length - allActive.length,
            effectiveMonthlyCents: totalMonthlyCents,
            effectiveMonthlyUsd: centsToUsd(totalMonthlyCents),
            effectiveMonthlyFormatted: formatCurrencyFromCents(totalMonthlyCents),
            effectiveYearlyCents: totalYearlyCents,
            effectiveYearlyUsd: centsToUsd(totalYearlyCents),
            effectiveYearlyFormatted: formatCurrencyFromCents(totalYearlyCents),
          },
          note: COST_SUMMARY_NOTE,
        };
      }),
  );

  server.registerTool(
    'list_categories',
    {
      title: 'List categories',
      description: 'List categories in a specific collection (by ID or name) or across all collections.',
      inputSchema: z.strictObject({
        collection: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Collection ID or name. Omit to list all collections.'),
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
      runMcpTool('list_categories', 'Failed to list categories.', async () => {
        assertMcpScope(ctx, 'subscriptions:read');

        const collections = await listMyCollections(ctx.userId);
        const targetCollections = collection ? [resolveCollectionMatch(collections, collection)] : collections;

        const results = await Promise.all(
          targetCollections.map(async (item) => {
            const categories = await listMyCategories(ctx.userId, item.id);

            return {
              collectionId: item.id,
              collectionName: item.name,
              categories: categories.map((category) => ({
                id: category.id,
                name: category.name,
              })),
            };
          }),
        );

        return { collections: results };
      }),
  );

  server.registerTool(
    'create_collection',
    {
      title: 'Create collection',
      description: 'Create a new collection with starter categories.',
      inputSchema: z.strictObject({
        name: collectionNameSchema.describe('Unique name for the new collection (1-100 characters).'),
      }),
      scopeChallenge: requireWriteScope,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ name }) =>
      runMcpTool('create_collection', 'Failed to create collection.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const created = await createMyCollection({
          userId: ctx.userId,
          name,
          plan: ctx.plan,
        });

        return {
          collection: {
            id: created.id,
            name: created.name,
          },
        };
      }),
  );

  server.registerTool(
    'rename_collection',
    {
      title: 'Rename collection',
      description: 'Rename an existing collection identified by its ID or current name.',
      inputSchema: z.strictObject({
        collection: z.string().trim().min(1).describe('Current collection ID or name.'),
        name: collectionNameSchema.describe('New unique name for the collection (1-100 characters).'),
      }),
      scopeChallenge: requireWriteScope,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ collection, name }) =>
      runMcpTool('rename_collection', 'Failed to rename collection.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const collections = await listMyCollections(ctx.userId);
        const target = resolveCollectionMatch(collections, collection);
        const updated = await renameMyCollection({
          userId: ctx.userId,
          collectionId: target.id,
          name,
        });

        return {
          collection: {
            id: updated.id,
            name: updated.name,
          },
        };
      }),
  );
}
