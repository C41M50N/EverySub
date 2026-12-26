import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { PLAN_TIERS, type PlanTier } from '@/features/plans/config';
import { useSetDevPlan } from '@/features/plans/mutations';
import { planQueryOptions } from '@/features/plans/queries';
import { isDev } from '@/lib/env';

export function DevPlanCard() {
  const { data: plan } = useQuery(planQueryOptions());
  const setDevPlan = useSetDevPlan();

  if (!isDev() || plan?.polarConfigured) {
    return null;
  }

  function handleSelect(tier: PlanTier) {
    if (plan?.tier === tier) {
      return;
    }

    setDevPlan.mutate(tier, {
      onSuccess: () =>
        toast.success(`Switched to ${tier === 'pro' ? 'Pro' : 'Free'} plan`),
      onError: () => toast.error('Failed to switch plan'),
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan preview</CardTitle>
        <CardDescription>
          Switch between Free and Pro limits locally. Stored in a dev-only
          cookie until Polar billing is connected.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {PLAN_TIERS.map((tier) => (
          <Button
            key={tier}
            variant={plan?.tier === tier ? 'default' : 'outline'}
            disabled={setDevPlan.isPending}
            onClick={() => handleSelect(tier)}
          >
            {tier === 'pro' ? 'Pro' : 'Free'}
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}
