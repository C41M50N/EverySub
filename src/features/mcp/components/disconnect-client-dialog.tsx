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
};

export function DisconnectClientDialog({
  client,
  onOpenChange,
}: DisconnectClientDialogProps) {
  const disconnectClient = useDisconnectMcpClient();

  function handleConfirm() {
    if (!client) {
      return;
    }

    disconnectClient.mutate(client.clientId, {
      onSuccess: () => {
        toast.success(`Disconnected “${client.name}”`);
        onOpenChange(false);
      },
      onError: () => toast.error('Failed to disconnect client'),
    });
  }

  return (
    <AlertDialog open={client !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Disconnect “{client?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            This revokes all active access and refresh tokens immediately.{' '}
            {client?.name} will need to authorize again to access your EverySub
            account.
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
