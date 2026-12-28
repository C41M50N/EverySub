import { and, desc, eq, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { oauthClient, oauthConsent } from '@/lib/db/auth-schema';

export const ACTIVE_CONSENT_ORDER = [
  sql`${oauthConsent.updatedAt} desc nulls last`,
  sql`${oauthConsent.createdAt} desc nulls last`,
  desc(oauthConsent.id),
] as const;

export type ActiveConsentGrant = {
  id: string;
  scopes: string[];
  createdAt: Date | null;
  updatedAt: Date | null;
  clientDisabled: boolean | null;
};

export async function getActiveConsentForClient(userId: string, clientId: string): Promise<ActiveConsentGrant | null> {
  const [row] = await db
    .select({
      id: oauthConsent.id,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      updatedAt: oauthConsent.updatedAt,
      clientDisabled: oauthClient.disabled,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
    .orderBy(...ACTIVE_CONSENT_ORDER)
    .limit(1);

  return row ?? null;
}

export function isJwtIssuedBeforeConsent(tokenIssuedAtSec: unknown, consentCreatedAt: Date | null): boolean {
  if (typeof tokenIssuedAtSec !== 'number' || !consentCreatedAt) {
    return false;
  }

  return tokenIssuedAtSec < Math.floor(consentCreatedAt.getTime() / 1000);
}

export function isCredentialIssuedBeforeConsent(
  credentialCreatedAt: Date | null,
  consentCreatedAt: Date | null,
): boolean {
  if (!credentialCreatedAt || !consentCreatedAt) {
    return false;
  }

  return credentialCreatedAt.getTime() < consentCreatedAt.getTime();
}
