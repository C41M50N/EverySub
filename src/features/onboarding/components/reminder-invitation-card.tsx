import { useNavigate } from '@tanstack/react-router';
import { BellIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { useMarkReminderInvitationShown } from '@/features/onboarding/mutations';
import type { ReminderInvitationData } from '@/features/onboarding/queries';
import { formatUpcomingDay } from '@/features/subscriptions/format';

type ReminderInvitationCardProps = {
  invitation: ReminderInvitationData | null;
  ready: boolean;
  currentCollection: { id: string; name: string };
  nextCharge: { name: string; date: string } | null;
  now: Date;
  onDismiss: () => void;
};

export function ReminderInvitationCard({
  invitation,
  ready,
  currentCollection,
  nextCharge,
  now,
  onDismiss,
}: ReminderInvitationCardProps) {
  const titleId = useId();
  const navigate = useNavigate();
  const { mutateAsync: markShown } = useMarkReminderInvitationShown();
  // Marking it shown drops it from the cache, so the card keeps its own copy.
  const [shown, setShown] = useState<ReminderInvitationData | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const startedRef = useRef(false);

  if (invitation && ready && !shown) {
    setShown(invitation);
  }

  const prepareInvitation = useCallback(
    async function prepareInvitation() {
      try {
        await markShown();
        setConfirmed(true);
      } catch {
        toast.error('Couldn’t load reminder setup. Try again.', {
          duration: Infinity,
          action: {
            label: 'Retry',
            onClick: () => void prepareInvitation(),
          },
        });
      }
    },
    [markShown],
  );

  useEffect(() => {
    if (shown && !startedRef.current) {
      startedRef.current = true;
      void prepareInvitation();
    }
  }, [shown, prepareInvitation]);

  // Once visible, leaving or either action is safe even if the connection drops.
  if (!shown || !confirmed || dismissed) {
    return null;
  }

  const collection = shown.collection ?? currentCollection;
  const charge = collection.id === currentCollection.id ? nextCharge : null;

  return (
    <section
      aria-labelledby={titleId}
      className="flex items-center gap-4 rounded-xl border border-primary/20 bg-primary/5 py-4 pr-5 pl-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-500 dark:border-primary-light/20 dark:bg-primary-light/5"
    >
      <span
        aria-hidden
        className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-card text-primary shadow-xs ring-1 ring-primary/15 dark:text-primary-light dark:ring-primary-light/20"
      >
        <BellIcon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 id={titleId} className="text-base font-semibold text-pretty">
          {charge
            ? `${charge.name} renews ${formatUpcomingDay(charge.date, now)}. Want a heads-up next time?`
            : 'Want a heads-up before renewals?'}
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">
          EverySub can let you know a few days before each charge in{' '}
          {collection.name}, by email, Discord, or webhook.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            setDismissed(true);
            onDismiss();
          }}
        >
          Not now
        </Button>
        <Button
          onClick={() =>
            void navigate({
              to: '/settings/notifications',
              search: { remindersFor: collection.id },
            })
          }
        >
          Set up reminders
        </Button>
      </div>
    </section>
  );
}
