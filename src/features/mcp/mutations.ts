import { useMutation, useQueryClient } from '@tanstack/react-query';

import { disconnectMcpClient } from '@/features/mcp/connections-api';
import { mcpQueryKey } from '@/features/mcp/queries';

export function useDisconnectMcpClient() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (clientId: string) => disconnectMcpClient({ data: { clientId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mcpQueryKey }),
  });
}
