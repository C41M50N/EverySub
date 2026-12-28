import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { ConnectedClientsCard } from '@/features/mcp/components/connected-clients-card';
import { McpSetupCard } from '@/features/mcp/components/mcp-setup-card';
import { mcpSettingsQueryOptions } from '@/features/mcp/queries';
import { MCP_PRO_MESSAGE, PLAN_PRICING } from '@/features/plans/config';
import { planQueryOptions } from '@/features/plans/queries';
import {
  ProUpgradeBanner,
  SettingsPage,
  SettingsPageHeader,
} from '@/features/settings/components/settings-page';
import { formatDocumentTitle } from '@/lib/document-title';

export const Route = createFileRoute('/_protected/settings/mcp')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(mcpSettingsQueryOptions()),
      context.queryClient.ensureQueryData(planQueryOptions()),
    ]),
  head: () => ({
    meta: [{ title: formatDocumentTitle('MCP · EverySub') }],
  }),
  component: McpSettingsPage,
});

function McpSettingsPage() {
  const { data } = useSuspenseQuery(mcpSettingsQueryOptions());

  return (
    <SettingsPage>
      <SettingsPageHeader
        eyebrow="Account"
        title="MCP"
        description="Connect AI assistants like Claude, ChatGPT, and Cursor to your subscriptions over OAuth."
      />

      {!data.mcpEnabled ? (
        <ProUpgradeBanner
          title={MCP_PRO_MESSAGE}
          description={
            data.clients.length > 0
              ? `Your connected clients are paused and kept intact. Upgrade ($${PLAN_PRICING.pro.monthlyPriceUsd}/month or $${PLAN_PRICING.pro.annualPriceUsd}/year) to resume MCP access, or disconnect them anytime below.`
              : `Upgrade ($${PLAN_PRICING.pro.monthlyPriceUsd}/month or $${PLAN_PRICING.pro.annualPriceUsd}/year) to connect Claude, ChatGPT, Cursor, and other MCP clients to your subscriptions.`
          }
        />
      ) : null}

      <McpSetupCard mcpUrl={data.mcpUrl} mcpEnabled={data.mcpEnabled} />

      <ConnectedClientsCard
        clients={data.clients}
        mcpEnabled={data.mcpEnabled}
      />

      <section
        aria-label="How MCP works"
        className="grid gap-6 border-t pt-6 text-sm sm:grid-cols-2"
      >
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Read and manage your schedule</h2>
          <p className="text-pretty text-muted-foreground">
            Connected clients can inspect collections, subscriptions, spending
            totals, upcoming renewals, and recorded invoices—and add, edit,
            deactivate, move, or delete subscriptions when write access is
            granted.
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Expected charges only</h2>
          <p className="text-pretty text-muted-foreground">
            EverySub tracks expected recurring billing from your schedule. It
            never connects to your bank, confirms actual payments, or cancels
            subscriptions with providers.
          </p>
        </div>
      </section>
    </SettingsPage>
  );
}
