import { createPolar, type Environment } from '@polar-sh/sdk/2027-01';
import { ENV } from 'varlock/env';

import polarConfig from '../../../polar.config';

export type PolarProductKey = 'pro_monthly' | 'pro_annual';

export const POLAR_PRO_BENEFIT_KEY = 'pro' as const;

export type PolarAvailability = { available: true; environment: Environment } | { available: false; message: string };

export function getPolarAccessToken(): string | null {
  const token = ENV.POLAR_ACCESS_TOKEN?.trim();

  return token ? token : null;
}

export function getPolarWebhookSecret(): string | null {
  const secret = ENV.POLAR_WEBHOOK_SECRET?.trim();

  return secret ? secret : null;
}

export function getPolarEnvironment(): Environment {
  return ENV.POLAR_ENVIRONMENT?.trim().toLowerCase() === 'production' ? 'production' : 'sandbox';
}

export function getPolarAvailability(): PolarAvailability {
  if (!getPolarAccessToken()) {
    return { available: false, message: 'Billing isn’t configured yet.' };
  }

  if (!getPolarWebhookSecret()) {
    return {
      available: false,
      message: 'Billing webhooks aren’t configured yet, so subscriptions can’t be synced.',
    };
  }

  return { available: true, environment: getPolarEnvironment() };
}

export function isPolarConfigured(): boolean {
  return getPolarAvailability().available;
}

let cachedClient: {
  token: string;
  environment: Environment;
  client: ReturnType<typeof createPolar<typeof polarConfig>>;
} | null = null;

export function getPolarClient() {
  const token = getPolarAccessToken();

  if (!token) {
    throw new Error('POLAR_ACCESS_TOKEN is not configured');
  }

  const environment = getPolarEnvironment();

  if (cachedClient && cachedClient.token === token && cachedClient.environment === environment) {
    return cachedClient.client;
  }

  const client = createPolar({
    accessToken: token,
    environment,
    config: polarConfig,
  });

  cachedClient = { token, environment, client };

  return client;
}

export function getBillingSettingsUrl(search?: Record<string, string>): string {
  const url = new URL('/settings/billing', ENV.BETTER_AUTH_URL);

  if (search) {
    for (const [key, value] of Object.entries(search)) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}
