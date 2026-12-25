import { CheckIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { TimeZoneCombobox } from '@/features/notifications/components/time-zone-combobox';
import { useSaveNotificationSchedule } from '@/features/notifications/mutations';
import { saveNotificationScheduleInputSchema } from '@/features/notifications/schema';
import {
  FALLBACK_TIME_ZONE,
  getBrowserTimeZone,
} from '@/features/notifications/time';
import {
  DEFAULT_REMINDER_LEAD_DAYS,
  MAX_REMINDER_LEAD_DAYS,
  MIN_REMINDER_LEAD_DAYS,
} from '@/lib/db/notification-schema';

const LEAD_DAY_OPTIONS = Array.from(
  { length: MAX_REMINDER_LEAD_DAYS - MIN_REMINDER_LEAD_DAYS + 1 },
  (_, index) => MIN_REMINDER_LEAD_DAYS + index,
);

const SAVED_STATUS_MS = 2500;

function formatLeadDays(days: number) {
  return `${days} ${days === 1 ? 'day' : 'days'} before`;
}

type Schedule = { timeZone: string; reminderLeadDays: number };

type SaveStatus =
  | { state: 'idle' }
  | { state: 'saving' }
  | { state: 'saved' }
  | {
      state: 'error';
      message: string;
      attempted: Schedule;
      previous: Schedule;
    };

export function ScheduleCard({
  schedule,
  notificationsEnabled = true,
}: {
  schedule: Schedule | null;
  notificationsEnabled?: boolean;
}) {
  return schedule === null ? (
    <FirstRunScheduleCard notificationsEnabled={notificationsEnabled} />
  ) : (
    <ConfiguredScheduleCard
      schedule={schedule}
      notificationsEnabled={notificationsEnabled}
    />
  );
}

function ScheduleFields({
  timeZone,
  leadDays,
  onTimeZoneChange,
  onLeadDaysChange,
  disabled,
  leadDaysDisabled,
  error,
  suggestTimeZone,
}: {
  timeZone: string;
  leadDays: number;
  onTimeZoneChange: (timeZone: string) => void;
  onLeadDaysChange: (leadDays: number) => void;
  disabled: boolean;
  leadDaysDisabled?: boolean;
  error?: string | null;
  suggestTimeZone?: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="notification-time-zone">Time zone</FieldLabel>
        <TimeZoneCombobox
          id="notification-time-zone"
          value={timeZone}
          onChange={onTimeZoneChange}
          disabled={disabled}
          invalid={Boolean(error)}
        />
        {suggestTimeZone ? (
          <FieldDescription>
            Suggested from this browser. Change it if you usually live somewhere
            else.
          </FieldDescription>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
      <Field>
        <FieldLabel htmlFor="notification-lead-days">
          Renewal reminders
        </FieldLabel>
        <Select
          value={leadDays}
          onValueChange={(value) => onLeadDaysChange(Number(value))}
        >
          <SelectTrigger
            id="notification-lead-days"
            className="w-full"
            disabled={disabled || leadDaysDisabled}
          >
            <SelectValue>
              {(value) => `${formatLeadDays(Number(value))} each charge`}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {LEAD_DAY_OPTIONS.map((days) => (
              <SelectItem key={days} value={days}>
                {formatLeadDays(days)} each charge
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

function FirstRunScheduleCard({
  notificationsEnabled,
}: {
  notificationsEnabled: boolean;
}) {
  const saveSchedule = useSaveNotificationSchedule();
  // Protected routes render client-only (ssr: 'data-only'), so getBrowserTimeZone() is safe on initial render.
  const [timeZone, setTimeZone] = useState(
    () => getBrowserTimeZone() ?? FALLBACK_TIME_ZONE,
  );
  const [leadDays, setLeadDays] = useState(DEFAULT_REMINDER_LEAD_DAYS);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = saveNotificationScheduleInputSchema.safeParse({
      timeZone,
      reminderLeadDays: leadDays,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check your schedule');
      return;
    }

    setError(null);
    saveSchedule.mutate(parsed.data, {
      onSuccess: () =>
        toast.success(
          notificationsEnabled ? 'Notifications set up' : 'Time zone saved',
        ),
      onError: (mutationError) => setError(mutationError.message),
    });
  }

  return (
    <Card size="sm" className="gap-0 pb-0">
      <form onSubmit={handleSubmit} className="contents">
        <CardHeader>
          <CardTitle>
            {notificationsEnabled
              ? 'Set up notifications'
              : 'Set up your time zone'}
          </CardTitle>
          <CardDescription>
            {notificationsEnabled
              ? 'Choose your time zone to start scheduling notifications. Every notification sends at 9:00 AM local time.'
              : 'Choose your time zone so invoices are recorded on the right day. Reminder scheduling activates when you upgrade to Pro.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="py-(--card-spacing)">
          <ScheduleFields
            timeZone={timeZone}
            leadDays={leadDays}
            onTimeZoneChange={(next) => {
              setTimeZone(next);
              setError(null);
            }}
            onLeadDaysChange={setLeadDays}
            disabled={saveSchedule.isPending}
            leadDaysDisabled={!notificationsEnabled}
            error={error}
            suggestTimeZone
          />
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/40 pb-(--card-spacing)">
          <p className="text-sm text-muted-foreground">
            {notificationsEnabled
              ? 'Monthly overviews send at 9:00 AM on the 1st.'
              : 'Your time zone sets when each renewal date rolls over.'}
          </p>
          <Button type="submit" disabled={saveSchedule.isPending}>
            {saveSchedule.isPending
              ? notificationsEnabled
                ? 'Turning on…'
                : 'Saving…'
              : notificationsEnabled
                ? 'Turn on scheduling'
                : 'Save time zone'}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function ConfiguredScheduleCard({
  schedule,
  notificationsEnabled,
}: {
  schedule: Schedule;
  notificationsEnabled: boolean;
}) {
  const saveSchedule = useSaveNotificationSchedule();
  const [draft, setDraft] = useState<Schedule | null>(null);
  const [status, setStatus] = useState<SaveStatus>({ state: 'idle' });
  // Each edit gets an id so stale callbacks and outdated Undo toasts cannot overwrite newer edits.
  const saveIdRef = useRef(0);
  const undoToastIdRef = useRef<string | number | null>(null);

  const displayed = draft ?? schedule;

  useEffect(() => {
    if (status.state !== 'saved') {
      return;
    }

    const timeout = window.setTimeout(
      () => setStatus({ state: 'idle' }),
      SAVED_STATUS_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [status]);

  function save(next: Schedule, previous: Schedule, { undoable = true } = {}) {
    if (undoToastIdRef.current !== null) {
      toast.dismiss(undoToastIdRef.current);
      undoToastIdRef.current = null;
    }

    setDraft(next);

    const parsed = saveNotificationScheduleInputSchema.safeParse(next);

    if (!parsed.success) {
      setStatus({
        state: 'error',
        message: parsed.error.issues[0]?.message ?? 'Check your schedule',
        attempted: next,
        previous,
      });
      return;
    }

    const saveId = ++saveIdRef.current;
    setStatus({ state: 'saving' });
    saveSchedule.mutate(parsed.data, {
      onSuccess: () => {
        if (saveId !== saveIdRef.current) {
          return;
        }

        setDraft(null);
        setStatus({ state: 'saved' });

        if (undoable) {
          undoToastIdRef.current = toast.success('Schedule updated', {
            description: 'Changes apply to upcoming reminders only.',
            action: {
              label: 'Undo',
              onClick: () => {
                if (saveId !== saveIdRef.current) {
                  return;
                }

                save(previous, next, { undoable: false });
              },
            },
          });
        }
      },
      onError: (error) => {
        if (saveId !== saveIdRef.current) {
          return;
        }

        setStatus({
          state: 'error',
          message: error.message || 'Couldn’t save your schedule.',
          attempted: next,
          previous,
        });
      },
    });
  }

  return (
    <Card size="sm" className="gap-0 pb-0">
      <CardHeader>
        <CardTitle>Schedule</CardTitle>
        <CardDescription>
          {notificationsEnabled
            ? 'Every notification sends at 9:00 AM in your time zone, which also sets the day each invoice is recorded.'
            : 'Your time zone sets the day each invoice is recorded. Reminder scheduling resumes when you upgrade to Pro.'}
        </CardDescription>
        <CardAction aria-live="polite" className="text-xs">
          {status.state === 'saving' ? (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Spinner className="size-3" />
              Saving…
            </span>
          ) : status.state === 'saved' ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <CheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              Saved
            </span>
          ) : status.state === 'error' ? (
            <span className="inline-flex items-center gap-2 text-destructive">
              Couldn’t save
              <Button
                size="xs"
                variant="outline"
                onClick={() => save(status.attempted, status.previous)}
              >
                Retry
              </Button>
            </span>
          ) : null}
        </CardAction>
      </CardHeader>
      <CardContent className="py-(--card-spacing)">
        <ScheduleFields
          timeZone={displayed.timeZone}
          leadDays={displayed.reminderLeadDays}
          onTimeZoneChange={(next) => {
            if (next !== displayed.timeZone) {
              save({ ...displayed, timeZone: next }, displayed);
            }
          }}
          onLeadDaysChange={(next) => {
            if (next !== displayed.reminderLeadDays) {
              save({ ...displayed, reminderLeadDays: next }, displayed);
            }
          }}
          disabled={false}
          leadDaysDisabled={!notificationsEnabled}
          error={status.state === 'error' ? status.message : null}
        />
      </CardContent>
      {notificationsEnabled ? (
        <CardFooter className="border-t bg-muted/40 pb-(--card-spacing) text-sm text-muted-foreground">
          Monthly overviews send at 9:00 AM on the 1st. Time zone changes apply
          to upcoming reminders only.
        </CardFooter>
      ) : null}
    </Card>
  );
}
