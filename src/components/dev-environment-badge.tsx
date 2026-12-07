import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/**
 * Marks the development build so it is never mistaken for production. Uses the
 * same green (#15803d) as `public/favicon-dev.svg`.
 */
export function DevEnvironmentBadge({ className }: { className?: string }) {
  if (!import.meta.env.DEV) return null;

  return (
    <Badge
      className={cn(
        'h-4 rounded-none bg-[#15803d] px-1.5 text-[10px] font-semibold tracking-wider text-white',
        className,
      )}
    >
      DEV
    </Badge>
  );
}
