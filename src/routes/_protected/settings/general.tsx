import { Radio as RadioPrimitive } from '@base-ui/react/radio';
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group';
import {
  createFileRoute,
  useHydrated,
  useRouteContext,
} from '@tanstack/react-router';
import {
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
  TerminalIcon,
} from 'lucide-react';
import { useTheme } from 'next-themes';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getUserAvatarUrl } from '@/features/auth/avatar';
import { signOut } from '@/features/auth/sign-out';
import {
  SettingsPage,
  SettingsPageHeader,
} from '@/features/settings/components/settings-page';
import { formatDocumentTitle } from '@/lib/document-title';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/_protected/settings/general')({
  head: () => ({
    meta: [{ title: formatDocumentTitle('General · EverySub') }],
  }),
  component: GeneralSettingsPage,
});

function GeneralSettingsPage() {
  const { user } = useRouteContext({ from: '/_protected' });

  return (
    <SettingsPage>
      <SettingsPageHeader
        eyebrow="Account"
        title="General"
        description="Your Google profile, appearance, and connected tools."
      />

      <Card size="sm" className="gap-0 pb-0">
        <CardHeader className="border-b pb-(--card-spacing)">
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 py-(--card-spacing) sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar className="size-12">
              <AvatarImage src={getUserAvatarUrl(user)} alt="" />
              <AvatarFallback>--</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate font-medium">{user.name}</p>
              <p className="truncate text-sm text-muted-foreground">
                {user.email}
              </p>
            </div>
          </div>
          <span className="inline-flex h-7 items-center gap-2 self-start rounded-md border bg-background px-2.5 text-xs font-medium sm:self-auto">
            <GoogleIcon className="size-3.5" />
            Signed in with Google
          </span>
        </CardContent>
        <CardFooter className="border-t bg-muted/40 pb-(--card-spacing) text-sm text-muted-foreground">
          Your name and email come from Google. Email notifications go to this
          address.
        </CardFooter>
      </Card>

      <Card size="sm">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">Appearance</h2>
            <p className="text-sm text-muted-foreground">
              Choose how EverySub looks on this device. System follows your OS
              theme.
            </p>
          </div>
          <ThemeToggleGroup />
        </CardContent>
      </Card>

      <Card size="sm">
        <CardContent className="flex items-start gap-3">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
            aria-hidden
          >
            <TerminalIcon className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-medium">MCP server access</h2>
              <span className="inline-flex h-5 items-center rounded-md bg-primary/10 px-1.5 text-[11px] font-medium text-primary">
                Pro
              </span>
              <span className="inline-flex h-5 items-center rounded-md border bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">
                Coming soon
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Connect Claude, Cursor, and other MCP clients to your
              subscriptions.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">Session</h2>
            <p className="text-sm text-muted-foreground">
              Log out of EverySub on this browser.
            </p>
          </div>
          <Button
            variant="outline"
            className="self-start border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive sm:self-auto"
            onClick={() => void signOut()}
          >
            <LogOutIcon data-icon="inline-start" />
            Log out
          </Button>
        </CardContent>
      </Card>
    </SettingsPage>
  );
}

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon },
] as const;

function ThemeToggleGroup() {
  const { theme, setTheme } = useTheme();
  const hydrated = useHydrated();
  // The stored theme is only known after hydration.
  const activeTheme = hydrated ? (theme ?? 'system') : undefined;

  return (
    <RadioGroupPrimitive
      value={activeTheme}
      onValueChange={(value) => {
        if (typeof value === 'string') {
          setTheme(value);
        }
      }}
      aria-label="Theme"
      className="inline-flex shrink-0 items-center gap-0.5 self-start rounded-lg border bg-muted/60 p-0.5 sm:self-auto"
    >
      {THEME_OPTIONS.map((option) => (
        <RadioPrimitive.Root
          key={option.value}
          value={option.value}
          className={cn(
            'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-checked:bg-background data-checked:text-foreground data-checked:shadow-xs data-checked:ring-1 data-checked:ring-border',
          )}
        >
          <option.icon className="size-3.5" aria-hidden />
          {option.label}
        </RadioPrimitive.Root>
      ))}
    </RadioGroupPrimitive>
  );
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.24 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.11V7.05H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.95l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}
