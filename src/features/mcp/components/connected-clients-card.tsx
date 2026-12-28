import { format } from 'date-fns';
import { ExternalLinkIcon, TerminalIcon, UnplugIcon } from 'lucide-react';
import { useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { DisconnectClientDialog } from '@/features/mcp/components/disconnect-client-dialog';
import type { ConnectedMcpClientItem } from '@/features/mcp/queries';

function formatConnectedDate(value: Date | string | null): string | null {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return format(date, 'MMM d, yyyy');
}

function getPermissionBadges(client: ConnectedMcpClientItem): string[] {
  const labels: string[] = [];

  if (client.canRead) {
    labels.push('Read');
  }

  if (client.canWrite) {
    labels.push('Write');
  }

  for (const scope of client.scopes) {
    if (
      scope.key === 'subscriptions:read' ||
      scope.key === 'subscriptions:write' ||
      scope.key === 'identity'
    ) {
      continue;
    }

    labels.push(scope.label);
  }

  return labels;
}

export function ConnectedClientsCard({
  clients,
  mcpEnabled,
}: {
  clients: ConnectedMcpClientItem[];
  mcpEnabled: boolean;
}) {
  const [disconnectTarget, setDisconnectTarget] =
    useState<ConnectedMcpClientItem | null>(null);
  const headingRef = useRef<HTMLDivElement | null>(null);

  return (
    <>
      <Card size="sm" className="gap-0 pb-0">
        <CardHeader className="border-b pb-(--card-spacing)">
          <CardTitle ref={headingRef} tabIndex={-1} className="outline-none">
            Connected clients
          </CardTitle>
          <CardDescription>
            MCP clients you’ve authorized to access your EverySub account.
          </CardDescription>
        </CardHeader>

        <CardContent className="p-0">
          {clients.length === 0 ? (
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <TerminalIcon />
                </EmptyMedia>
                <EmptyTitle>No clients connected yet</EmptyTitle>
                <EmptyDescription>
                  Add the server URL above in Claude, ChatGPT, Cursor, or
                  another MCP client to connect your account.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="divide-y">
              {clients.map((client) => {
                const connectedDate = formatConnectedDate(
                  client.connectedAt ?? client.updatedAt,
                );
                const permissions = getPermissionBadges(client);
                const showRedirect =
                  client.redirectTarget &&
                  client.redirectTarget !== client.name;

                return (
                  <li
                    key={client.clientId}
                    className="flex flex-col gap-3 px-(--card-spacing) py-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                        aria-hidden
                      >
                        <TerminalIcon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium">
                            {client.name}
                          </span>
                          {client.disabled ? (
                            <Badge
                              variant="secondary"
                              className="h-5 px-1.5 text-[11px]"
                            >
                              Disabled
                            </Badge>
                          ) : !mcpEnabled ? (
                            <Badge
                              variant="secondary"
                              className="h-5 px-1.5 text-[11px]"
                            >
                              Paused
                            </Badge>
                          ) : null}
                          {client.isLoopbackRedirect ? (
                            <Badge
                              variant="secondary"
                              className="h-5 px-1.5 text-[11px]"
                            >
                              Local client
                            </Badge>
                          ) : !client.isVerifiedClient ? (
                            <Badge
                              variant="outline"
                              className="h-5 px-1.5 text-[11px]"
                            >
                              Unverified
                            </Badge>
                          ) : null}
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          {showRedirect ? (
                            <span>{client.redirectTarget}</span>
                          ) : null}
                          {showRedirect && connectedDate ? (
                            <span aria-hidden>·</span>
                          ) : null}
                          {connectedDate ? (
                            <span>Connected {connectedDate}</span>
                          ) : null}
                          {client.verifiedUri ? (
                            <>
                              <span aria-hidden>·</span>
                              <a
                                href={client.verifiedUri}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"
                              >
                                Website
                                <ExternalLinkIcon
                                  className="size-3"
                                  aria-hidden
                                />
                              </a>
                            </>
                          ) : null}
                        </div>

                        {permissions.length > 0 ? (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {permissions.map((permission) => (
                              <span
                                key={permission}
                                className="inline-flex h-5 items-center rounded-md border bg-muted/40 px-1.5 text-[11px] font-medium text-muted-foreground"
                              >
                                {permission}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Disconnect ${client.name}`}
                      className="self-start border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive sm:self-center"
                      onClick={() => setDisconnectTarget(client)}
                    >
                      <UnplugIcon data-icon="inline-start" />
                      Disconnect
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <DisconnectClientDialog
        client={disconnectTarget}
        finalFocusRef={headingRef}
        onOpenChange={(open) => {
          if (!open) {
            setDisconnectTarget(null);
          }
        }}
      />
    </>
  );
}
