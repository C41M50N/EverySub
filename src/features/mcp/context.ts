import type { McpScope } from '@/features/mcp/config';
import type { PlanTier } from '@/features/plans/config';
import { UserFacingError } from '@/lib/errors';

export type McpAuthContext = {
  userId: string;
  clientId: string;
  scopes: ReadonlySet<string>;
  plan: PlanTier;
  now?: () => Date;
};

export function hasMcpScope(ctx: McpAuthContext, scope: McpScope): boolean {
  return ctx.scopes.has(scope);
}

export function assertMcpScope(ctx: McpAuthContext, scope: McpScope): void {
  if (!hasMcpScope(ctx, scope)) {
    throw new UserFacingError(`This action requires the "${scope}" permission.`);
  }
}
