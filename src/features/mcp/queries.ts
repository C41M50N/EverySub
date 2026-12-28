import { queryOptions } from '@tanstack/react-query';

import { getMcpSettings } from '@/features/mcp/connections-api';

export type McpSettingsResponse = Awaited<ReturnType<typeof getMcpSettings>>;
export type ConnectedMcpClientItem = McpSettingsResponse['clients'][number];

export const mcpQueryKey = ['mcp'] as const;
export const mcpSettingsQueryKey = [...mcpQueryKey, 'settings'] as const;

export function mcpSettingsQueryOptions() {
  return queryOptions({
    queryKey: mcpSettingsQueryKey,
    queryFn: () => getMcpSettings(),
  });
}
