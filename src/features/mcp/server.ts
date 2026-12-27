import { McpServer } from '@modelcontextprotocol/server';

import type { McpAuthContext } from '@/features/mcp/context';
import { registerCollectionTools } from '@/features/mcp/tools/collections';
import { registerInvoiceTools } from '@/features/mcp/tools/invoices';
import { registerSubscriptionTools } from '@/features/mcp/tools/subscriptions';

export const EVERYSUB_MCP_SERVER_NAME = 'everysub';
export const EVERYSUB_MCP_SERVER_VERSION = '1.0.0';

const EVERYSUB_MCP_INSTRUCTIONS = [
  'EverySub tracks expected recurring subscription billing in USD organized by collections and categories.',
  'Upcoming invoices are projected expected charges from current schedules, and recorded invoices are snapshots created when dates become due. Neither verifies that a payment succeeded; state this clearly when reporting amounts or renewals.',
  'EverySub does not connect to banks or cancel subscriptions with providers.',
  'Prefer deactivate_subscription when a user cancels or pauses a subscription so history stays intact; use delete_subscription only for permanent removal.',
].join(' ');

export function createEverySubMcpServer(ctx: McpAuthContext): McpServer {
  const server = new McpServer(
    {
      name: EVERYSUB_MCP_SERVER_NAME,
      version: EVERYSUB_MCP_SERVER_VERSION,
    },
    {
      instructions: EVERYSUB_MCP_INSTRUCTIONS,
    },
  );

  registerCollectionTools(server, ctx);
  registerSubscriptionTools(server, ctx);
  registerInvoiceTools(server, ctx);

  return server;
}
