import type * as React from 'react';
import { useState } from 'react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useDisconnectMcpClient } from '@/features/mcp/mutations';
import type { ConnectedMcpClientItem } from '@/features/mcp/queries';

type DisconnectClientDialogProps = {
  client: ConnectedMcpClientItem | null;
  onOpenChange: (open: boolean) => void;
  finalFocusRef?: React.RefObject<HTMLElement | null>;
};

export function DisconnectClientDialog({
  client,
  onOpenChange,
  finalFocusRef,
}: DisconnectClientDialogProps) {
  const disconnectClient = useDisconnectMcpClient();
  const [lastClient, setLastClient] = useState<ConnectedMcpClientItem | null>(
    client,
  );
  const [didDisconnect, setDidDisconnect] = useState(false);

  if (client && client.clientId !== lastClient?.clientId) {
    setLastClient(client);
  }

  const displayClient = client ?? lastClient;

  function handleOpenChange(open: boolean) {
    if (open) {
      setDidDisconnect(false);
    }
    onOpenChange(open);
  }

  function handleConfirm() {
    if (!client) {
      return;
    }

    disconnectClient.mutate(client.clientId, {
      onSuccess: () => {
        setDidDisconnect(true);
        toast.success(`Disconnected “${client.name}”`);
        onOpenChange(false);
      },
      onError: () => toast.error('Failed to disconnect client'),
    });
  }

  return (
    <AlertDialog open={client !== null} onOpenChange={handleOpenChange}>
      <AlertDialogContent
        finalFocus={didDisconnect && finalFocusRef ? finalFocusRef : true}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            Disconnect “{displayClient?.name}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            This revokes active access and refresh tokens immediately.{' '}
            {displayClient?.name} will need to authorize again to access your
            EverySub account.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={disconnectClient.isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={handleConfirm}
            disabled={disconnectClient.isPending}
          >
            {disconnectClient.isPending ? 'Disconnecting…' : 'Disconnect'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
