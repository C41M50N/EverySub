import {
  EllipsisIcon,
  KeyRoundIcon,
  MailIcon,
  MessageCircleIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  SendIcon,
  Trash2Icon,
  WebhookIcon,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { MenuActionItem } from '@/components/menu-action-item';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { DeleteDestinationDialog } from '@/features/notifications/components/delete-destination-dialog';
import {
  DESTINATION_TYPE_LABELS,
  DestinationHealthBadge,
  DestinationTypeIcon,
  EMAIL_STATUS_LABELS,
  formatTimestamp,
} from '@/features/notifications/components/destination-display';
import { DestinationFormDialog } from '@/features/notifications/components/destination-form-dialog';
import { EmailDestinationDialog } from '@/features/notifications/components/email-destination-dialog';
import {
  SigningSecretDialog,
  type RevealedSecret,
} from '@/features/notifications/components/signing-secret-dialog';
import {
  useRotateSigningSecret,
  useSendTestNotification,
  useSetDestinationPaused,
} from '@/features/notifications/mutations';
import type {
  DestinationRecord,
  NotificationSettingsData,
} from '@/features/notifications/queries';
import {
  formatUsedByCollections,
  isAttentionHealth,
  sortDestinationsByAttention,
} from '@/features/notifications/summary';
import type { NotificationKind } from '@/lib/db/notification-schema';
import { cn } from '@/lib/utils';

type WebhookType = 'webhook' | 'discord';

export function DestinationsCard({ data }: { data: NotificationSettingsData }) {
  const [addType, setAddType] = useState<WebhookType>('discord');
  const [addOpen, setAddOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<DestinationRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DestinationRecord | null>(
    null,
  );
  const [revealed, setRevealed] = useState<RevealedSecret | null>(null);
  const rotateSecret = useRotateSigningSecret();

  const hasEmail = data.destinations.some(
    (destination) => destination.type === 'email',
  );
  const webhookCount = data.destinations.filter(
    (destination) => destination.type !== 'email',
  ).length;
  const atWebhookLimit = webhookCount >= data.maxWebhookDestinations;
  const notificationsEnabled = data.notificationsEnabled;

  function openAdd(type: WebhookType) {
    setAddType(type);
    setAddOpen(true);
  }

  function handleRotate(destination: DestinationRecord) {
    rotateSecret.mutate(destination.id, {
      onSuccess: (result) =>
        setRevealed({
          destinationName: destination.name,
          signingSecret: result.signingSecret,
          previousSecretExpiresAt: result.previousSecretExpiresAt
            ? new Date(result.previousSecretExpiresAt)
            : undefined,
        }),
      onError: () => toast.error('Failed to rotate the signing secret'),
    });
  }

  return (
    <Card size="sm" className="gap-0 pb-0">
      <CardHeader className="border-b pb-(--card-spacing)">
        <CardTitle>Destinations</CardTitle>
        <CardDescription>
          Where notifications can go. Each collection chooses what to send
          where.
        </CardDescription>
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button size="sm" disabled={!notificationsEnabled} />}
            >
              <PlusIcon data-icon="inline-start" />
              Add destination
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Add a destination</DropdownMenuLabel>
                <DropdownMenuItem
                  disabled={
                    !notificationsEnabled || hasEmail || !data.email.available
                  }
                  onClick={() => setEmailOpen(true)}
                >
                  <MenuActionItem icon={MailIcon} label="Email" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!notificationsEnabled || atWebhookLimit}
                  onClick={() => openAdd('discord')}
                >
                  <MenuActionItem
                    icon={MessageCircleIcon}
                    label="Discord webhook"
                  />
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!notificationsEnabled || atWebhookLimit}
                  onClick={() => openAdd('webhook')}
                >
                  <MenuActionItem icon={WebhookIcon} label="Webhook" />
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>
      <CardContent className="p-0">
        {notificationsEnabled && atWebhookLimit ? (
          <p className="border-b bg-muted/40 px-(--card-spacing) py-3 text-sm text-muted-foreground">
            You’ve reached the limit of {data.maxWebhookDestinations} webhook
            and Discord destinations. Remove one to add another.
          </p>
        ) : null}
        {!notificationsEnabled ? null : !data.email.available ? (
          <p className="border-b bg-muted/40 px-(--card-spacing) py-3 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              Email is unavailable.
            </span>{' '}
            {data.email.message} Discord and webhooks still work.
          </p>
        ) : hasEmail ? null : (
          <p className="border-b bg-muted/40 px-(--card-spacing) py-3 text-sm text-muted-foreground">
            Email notifications go to your verified account email,{' '}
            {data.account.email}.
          </p>
        )}

        {data.destinations.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SendIcon />
              </EmptyMedia>
              <EmptyTitle>No destinations yet</EmptyTitle>
              <EmptyDescription>
                Add email, a Discord webhook, or your own webhook. Then turn it
                on for the collections you want to hear about.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y">
            {sortDestinationsByAttention(data.destinations).map(
              (destination) => (
                <DestinationRow
                  key={destination.id}
                  destination={destination}
                  notificationsEnabled={notificationsEnabled}
                  onEdit={() => setEditTarget(destination)}
                  onDelete={() => setDeleteTarget(destination)}
                  onRotate={() => handleRotate(destination)}
                />
              ),
            )}
          </ul>
        )}
      </CardContent>

      <DestinationFormDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        type={addType}
        onCreated={({ signingSecret, name }) => {
          if (signingSecret) {
            setRevealed({ destinationName: name, signingSecret });
          }
        }}
      />
      <DestinationFormDialog
        open={editTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditTarget(null);
          }
        }}
        destination={editTarget}
      />
      <EmailDestinationDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        accountEmail={data.account.email}
      />
      <DeleteDestinationDialog
        destination={deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
      />
      <SigningSecretDialog
        secret={revealed}
        onOpenChange={(open) => {
          if (!open) {
            setRevealed(null);
          }
        }}
      />
    </Card>
  );
}

type DestinationRowProps = {
  destination: DestinationRecord;
  notificationsEnabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRotate: () => void;
};

function DestinationRow({
  destination,
  notificationsEnabled,
  onEdit,
  onDelete,
  onRotate,
}: DestinationRowProps) {
  const sendTest = useSendTestNotification();
  const setPaused = useSetDestinationPaused();
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const usedBy = formatUsedByCollections(destination.routes, {
    maxVisible: 2,
    includeKinds: true,
  });
  const isProblem = isAttentionHealth(destination.health);
  const lastActivity = destination.lastSuccessAt
    ? `Last ${destination.type === 'email' ? 'accepted' : 'delivered'} ${formatTimestamp(destination.lastSuccessAt)}`
    : destination.lastFailureAt
      ? 'Nothing delivered yet'
      : null;
  const usedByLabel = usedBy
    ? `Used by ${usedBy}${notificationsEnabled ? '' : ' (paused)'}`
    : 'Not used by any collection yet';
  // Healthy rows repeat their status in the badge, so only problems and
  // pauses keep the longer health message.
  const showHealthMessage = isProblem || destination.health === 'paused';

  function handleTest(kind: NotificationKind) {
    setTestResult(null);
    sendTest.mutate(
      { destinationId: destination.id, kind },
      {
        onSuccess: (result) => setTestResult(result),
        onError: (error) =>
          setTestResult({ ok: false, message: error.message }),
      },
    );
  }

  function handlePausedChange(paused: boolean) {
    setPaused.mutate(
      { destinationId: destination.id, paused },
      {
        onSuccess: () =>
          toast.success(
            paused
              ? `Paused “${destination.name}”`
              : `Resumed “${destination.name}”`,
          ),
        onError: () => toast.error('Failed to update the destination'),
      },
    );
  }

  return (
    <li className="flex flex-col gap-3 px-(--card-spacing) py-4 sm:flex-row sm:items-start">
      <DestinationTypeIcon
        type={destination.type}
        className={cn(
          'size-8',
          isProblem && 'bg-destructive/10 text-destructive ring-destructive/20',
        )}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-medium">{destination.name}</h3>
          <DestinationHealthBadge health={destination.health} />
        </div>
        <p className="text-xs break-all text-muted-foreground">
          {DESTINATION_TYPE_LABELS[destination.type]} · {destination.target}
        </p>
        {showHealthMessage && destination.healthMessage ? (
          <p
            className={cn(
              'text-xs',
              isProblem ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {destination.healthMessage}
          </p>
        ) : null}
        <p
          className={cn(
            'text-xs text-muted-foreground',
            !notificationsEnabled && 'opacity-70',
          )}
        >
          {lastActivity ? `${lastActivity} · ` : ''}
          {usedByLabel}
          {destination.lastFailureAt
            ? ` · Last failure ${formatTimestamp(destination.lastFailureAt)}`
            : ''}
        </p>
        {destination.latestEmail ? (
          <p className="text-xs text-muted-foreground">
            Latest email: {EMAIL_STATUS_LABELS[destination.latestEmail.status]}{' '}
            ({formatTimestamp(destination.latestEmail.at)})
          </p>
        ) : null}
        {destination.previousSecretExpiresAt ? (
          <p className="text-xs text-muted-foreground">
            Earlier signing secrets also sign requests until{' '}
            {formatTimestamp(destination.previousSecretExpiresAt)}.
          </p>
        ) : null}
        <p
          role="status"
          className={cn(
            'mt-1 text-xs empty:sr-only',
            testResult?.ok === false ? 'text-destructive' : 'text-foreground',
          )}
        >
          {sendTest.isPending
            ? 'Sending test…'
            : testResult
              ? `${testResult.ok ? 'Test sent.' : 'Test failed.'} ${testResult.message}`
              : ''}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        {destination.paused ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => handlePausedChange(false)}
            disabled={setPaused.isPending || !notificationsEnabled}
          >
            <PlayIcon data-icon="inline-start" />
            Resume
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                variant="outline"
                disabled={sendTest.isPending || !notificationsEnabled}
              />
            }
          >
            <SendIcon data-icon="inline-start" />
            Send test
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Sample data only</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => handleTest('renewal_reminder')}>
                Test renewal reminder
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleTest('monthly_overview')}>
                Test monthly overview
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Options for ${destination.name}`}
              />
            }
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuItem
                disabled={!notificationsEnabled}
                onClick={onEdit}
              >
                <MenuActionItem
                  icon={PencilIcon}
                  label={destination.type === 'email' ? 'Rename' : 'Edit'}
                />
              </DropdownMenuItem>
              {destination.type === 'webhook' ? (
                <DropdownMenuItem
                  disabled={!notificationsEnabled}
                  onClick={onRotate}
                >
                  <MenuActionItem
                    icon={KeyRoundIcon}
                    label="Rotate signing secret"
                  />
                </DropdownMenuItem>
              ) : null}
              {destination.paused ? null : (
                <DropdownMenuItem onClick={() => handlePausedChange(true)}>
                  <MenuActionItem icon={PauseIcon} label="Pause" />
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onDelete}>
                <MenuActionItem
                  variant="destructive"
                  icon={Trash2Icon}
                  label="Delete"
                />
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
