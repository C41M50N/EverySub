import { webhooks } from '@polar-sh/sdk/2027-01';
import { createFileRoute } from '@tanstack/react-router';

import { getPolarWebhookSecret } from '@/features/billing/polar';
import { handlePolarWebhookEvent, POLAR_MIN_WEBHOOK_API_VERSION } from '@/features/billing/server';

const MAX_BODY_BYTES = 256 * 1024;

async function handlePolarWebhook(request: Request): Promise<Response> {
  const secret = getPolarWebhookSecret();

  if (!secret) {
    return new Response('Not configured', { status: 503 });
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0);

  if (declaredLength > MAX_BODY_BYTES) {
    return new Response('Payload Too Large', { status: 413 });
  }

  // Signature verification covers the exact raw bytes Polar sent.
  const body = await request.text();

  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
    return new Response('Payload Too Large', { status: 413 });
  }

  const webhookId = request.headers.get('webhook-id')?.trim();

  if (!webhookId) {
    return new Response('Missing webhook-id', { status: 400 });
  }

  let event: webhooks.WebhookPayload;

  try {
    event = await webhooks.validateEvent(
      body,
      {
        'webhook-id': webhookId,
        'webhook-timestamp': request.headers.get('webhook-timestamp') ?? '',
        'webhook-signature': request.headers.get('webhook-signature') ?? '',
      },
      secret,
    );
  } catch (error) {
    if (error instanceof webhooks.PolarWebhookVerificationError) {
      return new Response('Invalid signature', { status: 403 });
    }

    // Acknowledge signed events this SDK version doesn't model so Polar doesn't retry them.
    if (error instanceof webhooks.PolarWebhookUnknownTypeError) {
      return new Response(null, { status: 202 });
    }

    if (error instanceof webhooks.PolarWebhookError) {
      return new Response('Invalid payload', { status: 400 });
    }

    throw error;
  }

  const outcome = await handlePolarWebhookEvent(webhookId, event);

  if (outcome === 'unsupported_version') {
    console.error(
      `Polar webhook ${webhookId} used API version ${event.api_version}; configure ${POLAR_MIN_WEBHOOK_API_VERSION} or newer.`,
    );
    return new Response(`Unsupported webhook API version; configure ${POLAR_MIN_WEBHOOK_API_VERSION}.`, {
      status: 400,
    });
  }

  return new Response(null, { status: 202 });
}

export const Route = createFileRoute('/api/webhooks/polar')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => handlePolarWebhook(request),
    },
  },
});
