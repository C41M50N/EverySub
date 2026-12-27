import type { McpServer } from '@modelcontextprotocol/server';
import { addMonths, parseISO } from 'date-fns';
import { z } from 'zod';

import { categoryNameSchema } from '@/features/categories/schema';
import { createMyCategory } from '@/features/categories/server';
import { listMyCollections } from '@/features/collections/server';
import { projectInvoices, toDateKey } from '@/features/invoices/domain';
import { listMyInvoices } from '@/features/invoices/server';
import { assertMcpScope, type McpAuthContext } from '@/features/mcp/context';
import {
  buildFallbackIconRef,
  centsToUsd,
  dollarsToCents,
  inferKnownServiceDomain,
  normalizeExplicitDomain,
  PROJECTED_INVOICES_NOTE,
  RECORDED_INVOICES_NOTE,
  resolveCollectionMatch,
  runMcpTool,
} from '@/features/mcp/format';
import { getUserLocalDate } from '@/features/notifications/user-time-zone';
import { setUpMyAccount } from '@/features/onboarding/server';
import { effectiveMonthlyCents, effectiveYearlyCents, formatCurrencyFromCents } from '@/features/subscriptions/cost';
import { searchBrands } from '@/features/subscriptions/icons/server';
import { subscriptionCostFrequencySchema } from '@/features/subscriptions/schema';
import {
  createMySubscription,
  deactivateMySubscriptions,
  deleteMySubscriptions,
  getMySubscription,
  listMySubscriptions,
  moveMySubscriptions,
  reactivateMySubscriptions,
  type SubscriptionListItem,
  updateMySubscription,
} from '@/features/subscriptions/server';
import { UserFacingError } from '@/lib/errors';

const subscriptionNameInputSchema = z.string().trim().min(1, 'Name is required').max(100);
const isoDateInputSchema = z.iso.date({ error: 'Use YYYY-MM-DD date format.' });

function formatSubscriptionOutput(subscription: SubscriptionListItem, collectionNameById: ReadonlyMap<string, string>) {
  const monthlyCents = Math.round(effectiveMonthlyCents(subscription));
  const yearlyCents = Math.round(effectiveYearlyCents(subscription));

  return {
    id: subscription.id,
    name: subscription.name,
    status: subscription.status,
    collectionId: subscription.collectionId,
    collectionName: collectionNameById.get(subscription.collectionId) ?? null,
    category: subscription.category,
    domain: subscription.iconRef,
    costAmountCents: subscription.costAmount,
    costUsd: centsToUsd(subscription.costAmount),
    costFormatted: formatCurrencyFromCents(subscription.costAmount),
    costFrequency: subscription.costFrequency,
    effectiveMonthlyCents: monthlyCents,
    effectiveMonthlyUsd: centsToUsd(monthlyCents),
    effectiveYearlyCents: yearlyCents,
    effectiveYearlyUsd: centsToUsd(yearlyCents),
    nextInvoiceDate: subscription.nextInvoiceDate,
    notificationsIncluded: subscription.notificationsIncluded,
    deactivatedAt: subscription.deactivatedAt ? subscription.deactivatedAt.toISOString() : null,
  };
}

async function resolveIconRef(name: string, explicitDomain?: string): Promise<string> {
  if (explicitDomain !== undefined) {
    return normalizeExplicitDomain(explicitDomain);
  }

  const known = inferKnownServiceDomain(name);

  if (known) {
    return known;
  }

  const brands = await searchBrands(name);
  const topDomain = brands[0]?.domain?.trim();

  return topDomain ? normalizeExplicitDomain(topDomain) : buildFallbackIconRef(name);
}

async function resolveTargetCollectionForCreate(userId: string, collectionQuery?: string) {
  let collections = await listMyCollections(userId);

  if (collections.length === 0) {
    await setUpMyAccount({ userId });
    collections = await listMyCollections(userId);
  }

  if (collectionQuery) {
    return resolveCollectionMatch(collections, collectionQuery);
  }

  if (collections.length === 1) {
    return collections[0];
  }

  const available = collections.map((item) => item.name).join(', ');
  throw new UserFacingError(
    `Specify which collection to add this subscription to. Available collections: ${available}.`,
  );
}

export function registerSubscriptionTools(server: McpServer, ctx: McpAuthContext) {
  server.registerTool(
    'list_subscriptions',
    {
      title: 'List subscriptions',
      description:
        'List subscriptions with optional filters by collection (ID or name), status (active, inactive, or all), category name, or search term.',
      inputSchema: z.object({
        collection: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Collection ID or name. Omit to include all collections.'),
        status: z
          .enum(['active', 'inactive', 'all'])
          .default('active')
          .describe('Filter by status. Defaults to "active".'),
        category: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Filter by category name (case-insensitive, or "Uncategorized").'),
        search: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Case-insensitive substring match against subscription name.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ collection, status, category, search }) =>
      runMcpTool('Failed to list subscriptions.', async () => {
        assertMcpScope(ctx, 'subscriptions:read');

        const collections = await listMyCollections(ctx.userId);
        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));
        const matchedCollection = collection ? resolveCollectionMatch(collections, collection) : null;

        const rows = await listMySubscriptions(ctx.userId, {
          collectionId: matchedCollection?.id,
          status: status === 'all' ? undefined : status,
        });

        const categoryFilter = category?.toLowerCase();
        const searchFilter = search?.toLowerCase();

        const filtered = rows.filter((row) => {
          if (categoryFilter) {
            const label = (row.category ?? 'Uncategorized').toLowerCase();
            if (label !== categoryFilter) {
              return false;
            }
          }

          if (searchFilter && !row.name.toLowerCase().includes(searchFilter)) {
            return false;
          }

          return true;
        });

        return {
          count: filtered.length,
          subscriptions: filtered.map((row) => formatSubscriptionOutput(row, collectionNameById)),
        };
      }),
  );

  server.registerTool(
    'get_subscription',
    {
      title: 'Get subscription details',
      description:
        'Get full details for a single subscription by ID, including its upcoming projected charges and recent recorded invoice snapshots.',
      inputSchema: z.object({
        subscriptionId: z.string().trim().min(1).describe('Subscription ID.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ subscriptionId }) =>
      runMcpTool('Failed to load subscription.', async () => {
        assertMcpScope(ctx, 'subscriptions:read');

        const [subscription, collections] = await Promise.all([
          getMySubscription(ctx.userId, subscriptionId),
          listMyCollections(ctx.userId),
        ]);

        if (!subscription) {
          throw new UserFacingError('Subscription not found.');
        }

        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));
        const now = ctx.now?.() ?? new Date();
        const [today, recordedRows] = await Promise.all([
          getUserLocalDate(ctx.userId, now),
          listMyInvoices(ctx.userId, { subscriptionId, limit: 10 }),
        ]);

        const upcoming =
          subscription.status === 'active'
            ? projectInvoices([subscription], {
                startDate: today,
                endDate: toDateKey(addMonths(parseISO(today), 24)),
              })
                .slice(0, 3)
                .map((invoice) => ({
                  date: invoice.date,
                  amountCents: invoice.amount,
                  amountUsd: centsToUsd(invoice.amount),
                  amountFormatted: formatCurrencyFromCents(invoice.amount),
                  kind: invoice.kind,
                }))
            : [];

        return {
          subscription: formatSubscriptionOutput(subscription, collectionNameById),
          upcomingProjectedCharges: upcoming,
          recentRecordedInvoices: recordedRows.map((row) => ({
            id: row.id,
            date: row.invoiceDate,
            amountCents: row.amount,
            amountUsd: centsToUsd(row.amount),
            amountFormatted: formatCurrencyFromCents(row.amount),
            category: row.category,
            kind: 'recorded' as const,
          })),
          notes: {
            upcoming: PROJECTED_INVOICES_NOTE,
            recorded: RECORDED_INVOICES_NOTE,
          },
        };
      }),
  );

  server.registerTool(
    'create_subscription',
    {
      title: 'Create subscription',
      description:
        'Add a new active subscription in USD. Resolves collection and category by name (creating the category if needed).',
      inputSchema: z.object({
        name: subscriptionNameInputSchema.describe('Subscription service name (e.g., "Netflix").'),
        costUsd: z.number().nonnegative().describe('Recurring cost in USD (e.g., 15.99).'),
        costFrequency: subscriptionCostFrequencySchema.describe(
          'Billing cadence: weekly, monthly, yearly, or biennially.',
        ),
        nextInvoiceDate: isoDateInputSchema.describe('Next expected renewal date in YYYY-MM-DD format.'),
        collection: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Collection ID or name. Optional when the account has only one collection.'),
        category: categoryNameSchema
          .nullable()
          .optional()
          .describe('Category name within the collection (created if it does not exist), or null for Uncategorized.'),
        domain: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe('Optional service domain for the brand icon (e.g., "netflix.com").'),
        notificationsIncluded: z
          .boolean()
          .optional()
          .describe('Whether renewal reminders may include this subscription. Defaults to true.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ name, costUsd, costFrequency, nextInvoiceDate, collection, category, domain, notificationsIncluded }) =>
      runMcpTool('Failed to create subscription.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const costAmount = dollarsToCents(costUsd);
        const targetCollection = await resolveTargetCollectionForCreate(ctx.userId, collection);
        const [iconRef, resolvedCategory] = await Promise.all([
          resolveIconRef(name, domain),
          category
            ? createMyCategory({
                userId: ctx.userId,
                collectionId: targetCollection.id,
                name: category,
                plan: ctx.plan,
              })
            : Promise.resolve(null),
        ]);

        const created = await createMySubscription({
          userId: ctx.userId,
          name,
          collectionId: targetCollection.id,
          iconRef,
          categoryId: resolvedCategory?.id ?? null,
          costAmount,
          costFrequency,
          nextInvoiceDate,
          notificationsIncluded,
          plan: ctx.plan,
        });

        return {
          subscription: formatSubscriptionOutput(
            { ...created, category: resolvedCategory?.name ?? null },
            new Map([[targetCollection.id, targetCollection.name]]),
          ),
        };
      }),
  );

  server.registerTool(
    'update_subscription',
    {
      title: 'Update subscription',
      description:
        'Update fields on an existing subscription (name, costUsd, costFrequency, nextInvoiceDate, category, domain, or notificationsIncluded). Use move_subscriptions to change its collection.',
      inputSchema: z.object({
        subscriptionId: z.string().trim().min(1).describe('ID of the subscription to update.'),
        name: subscriptionNameInputSchema.optional(),
        costUsd: z.number().nonnegative().optional().describe('Updated recurring cost in USD (e.g., 19.99).'),
        costFrequency: subscriptionCostFrequencySchema.optional(),
        nextInvoiceDate: isoDateInputSchema.optional().describe('Updated next expected renewal date (YYYY-MM-DD).'),
        category: z
          .union([categoryNameSchema, z.literal(''), z.null()])
          .optional()
          .describe('Category name to assign (created if needed), or null / empty string to clear.'),
        domain: z.string().trim().min(1).max(200).optional().describe('Updated brand icon domain.'),
        notificationsIncluded: z.boolean().optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({
      subscriptionId,
      name,
      costUsd,
      costFrequency,
      nextInvoiceDate,
      category,
      domain,
      notificationsIncluded,
    }) =>
      runMcpTool('Failed to update subscription.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const hasUpdates =
          name !== undefined ||
          costUsd !== undefined ||
          costFrequency !== undefined ||
          nextInvoiceDate !== undefined ||
          category !== undefined ||
          domain !== undefined ||
          notificationsIncluded !== undefined;

        if (!hasUpdates) {
          throw new UserFacingError('Provide at least one field to update.');
        }

        const existing = await getMySubscription(ctx.userId, subscriptionId);

        if (!existing) {
          throw new UserFacingError('Subscription not found.');
        }

        let categoryId: string | null | undefined;
        let categoryName: string | null = existing.category;

        if (category !== undefined) {
          if (category === null || category === '') {
            categoryId = null;
            categoryName = null;
          } else {
            const resolved = await createMyCategory({
              userId: ctx.userId,
              collectionId: existing.collectionId,
              name: category,
              plan: ctx.plan,
            });
            categoryId = resolved.id;
            categoryName = resolved.name;
          }
        }

        const updated = await updateMySubscription({
          userId: ctx.userId,
          subscriptionId,
          name,
          iconRef: domain !== undefined ? normalizeExplicitDomain(domain) : undefined,
          categoryId,
          costAmount: costUsd !== undefined ? dollarsToCents(costUsd) : undefined,
          costFrequency,
          nextInvoiceDate,
          notificationsIncluded,
        });

        const collections = await listMyCollections(ctx.userId);
        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));

        return {
          subscription: formatSubscriptionOutput({ ...updated, category: categoryName }, collectionNameById),
        };
      }),
  );

  server.registerTool(
    'deactivate_subscription',
    {
      title: 'Deactivate subscription',
      description:
        'Mark an active subscription inactive without deleting it or its recorded invoice history. Prefer this over delete_subscription when a user cancels a service.',
      inputSchema: z.object({
        subscriptionId: z.string().trim().min(1).describe('ID of the active subscription to deactivate.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ subscriptionId }) =>
      runMcpTool('Failed to deactivate subscription.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const existing = await getMySubscription(ctx.userId, subscriptionId);

        if (!existing) {
          throw new UserFacingError('Subscription not found.');
        }

        if (existing.status === 'inactive') {
          throw new UserFacingError(`"${existing.name}" is already inactive.`);
        }

        const { subscriptions } = await deactivateMySubscriptions({
          userId: ctx.userId,
          subscriptionIds: [subscriptionId],
        });
        const collections = await listMyCollections(ctx.userId);
        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));

        return {
          subscription: formatSubscriptionOutput(
            { ...subscriptions[0], category: existing.category },
            collectionNameById,
          ),
        };
      }),
  );

  server.registerTool(
    'reactivate_subscription',
    {
      title: 'Reactivate subscription',
      description:
        'Reactivate an inactive subscription. Optionally set a custom nextInvoiceDate (today or later in the user timezone); otherwise advances the previous schedule to the next upcoming date.',
      inputSchema: z.object({
        subscriptionId: z.string().trim().min(1).describe('ID of the inactive subscription to reactivate.'),
        nextInvoiceDate: isoDateInputSchema
          .optional()
          .describe('Optional next expected renewal date (YYYY-MM-DD, today or later).'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ subscriptionId, nextInvoiceDate }) =>
      runMcpTool('Failed to reactivate subscription.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const existing = await getMySubscription(ctx.userId, subscriptionId);

        if (!existing) {
          throw new UserFacingError('Subscription not found.');
        }

        if (existing.status === 'active') {
          throw new UserFacingError(`"${existing.name}" is already active.`);
        }

        const [reactivated] = await reactivateMySubscriptions({
          userId: ctx.userId,
          subscriptionIds: [subscriptionId],
          nextInvoiceDate,
        });
        const collections = await listMyCollections(ctx.userId);
        const collectionNameById = new Map(collections.map((item) => [item.id, item.name]));

        return {
          subscription: formatSubscriptionOutput({ ...reactivated, category: existing.category }, collectionNameById),
        };
      }),
  );

  server.registerTool(
    'move_subscriptions',
    {
      title: 'Move subscriptions',
      description: 'Move one or more subscriptions into another collection (identified by ID or name).',
      inputSchema: z.object({
        subscriptionIds: z
          .array(z.string().trim().min(1))
          .min(1)
          .max(500)
          .refine((ids) => new Set(ids).size === ids.length, 'Subscription IDs must be unique.')
          .describe('Subscription IDs to move.'),
        targetCollection: z.string().trim().min(1).describe('Destination collection ID or name.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ subscriptionIds, targetCollection }) =>
      runMcpTool('Failed to move subscriptions.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const collections = await listMyCollections(ctx.userId);
        const destination = resolveCollectionMatch(collections, targetCollection);
        const moved = await moveMySubscriptions({
          userId: ctx.userId,
          subscriptionIds,
          collectionId: destination.id,
          plan: ctx.plan,
        });

        return {
          movedCount: moved.length,
          targetCollection: {
            id: destination.id,
            name: destination.name,
          },
          subscriptionIds: moved.map((row) => row.id),
        };
      }),
  );

  server.registerTool(
    'delete_subscription',
    {
      title: 'Delete subscription',
      description:
        'Permanently delete a subscription. Recorded invoice snapshots remain preserved in history. Prefer deactivate_subscription unless the user explicitly wants permanent removal.',
      inputSchema: z.object({
        subscriptionId: z.string().trim().min(1).describe('ID of the subscription to permanently delete.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ subscriptionId }) =>
      runMcpTool('Failed to delete subscription.', async () => {
        assertMcpScope(ctx, 'subscriptions:write');

        const existing = await getMySubscription(ctx.userId, subscriptionId);

        if (!existing) {
          throw new UserFacingError('Subscription not found.');
        }

        const [deleted] = await deleteMySubscriptions({
          userId: ctx.userId,
          subscriptionIds: [subscriptionId],
        });

        return {
          deleted: {
            id: deleted.id,
            name: deleted.name,
            collectionId: deleted.collectionId,
          },
          note: 'Subscription permanently deleted. Previously recorded invoice snapshots remain preserved.',
        };
      }),
  );
}
