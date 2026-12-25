import { Link } from '@tanstack/react-router';
import { SparklesIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function SettingsPage({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex w-full max-w-[820px] flex-col gap-6 px-6 py-8 md:px-14 md:py-11',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SettingsPageHeader({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{eyebrow}</p>
      <h1 className="font-heading text-2xl font-semibold tracking-tight">
        {title}
      </h1>
      <p className="max-w-xl text-sm text-pretty text-muted-foreground">
        {description}
      </p>
    </header>
  );
}

export function ProUpgradeBanner({
  title = 'Notifications are included with Pro',
  description,
}: {
  title?: string;
  description: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
        aria-hidden
      >
        <SparklesIcon className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="text-sm text-pretty text-muted-foreground">
          {description}
        </p>
      </div>
      <Button
        size="sm"
        className="self-start sm:self-auto"
        nativeButton={false}
        render={<Link to="/settings/billing" />}
      >
        Upgrade to Pro
      </Button>
    </section>
  );
}

export function PlanPill({
  tier,
  className,
}: {
  tier: 'free' | 'pro';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[11px] font-medium',
        tier === 'pro'
          ? 'bg-primary/10 text-primary'
          : 'border bg-background text-foreground',
        className,
      )}
    >
      {tier === 'pro' ? 'Pro' : 'Free'}
    </span>
  );
}
