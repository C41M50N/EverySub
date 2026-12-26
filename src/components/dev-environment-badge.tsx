import { Badge } from '@/components/ui/badge';
import { isDev } from '@/lib/env';
import { cn } from '@/lib/utils';

export function DevEnvironmentBadge({ className }: { className?: string }) {
  if (!isDev()) return null;

  return (
    <Badge
      className={cn(
        // Matches public/favicon-dev.svg.
        'h-4 rounded-none bg-[#22c55e] px-1.5 text-[10px] font-semibold tracking-wider text-white',
        className,
      )}
    >
      DEV
    </Badge>
  );
}
