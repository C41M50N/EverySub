import { createHash, createHmac, randomBytes } from 'node:crypto';

import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { addDays } from 'date-fns';
import { and, eq } from 'drizzle-orm';
import { ENV } from 'varlock/env';
import { describe, expect, it } from 'vitest';

import { createMyCategory, listMyCategories } from '@/features/categories/server';
import { createMyCollection } from '@/features/collections/server';
import type { McpAuthContext } from '@/features/mcp/context';
import { handleAuthRouteRequest } from '@/features/mcp/discovery';
import { handleMcpHttpRequest } from '@/features/mcp/http';
import { extractSignedOAuthQuery } from '@/features/mcp/oauth-utils';
import { createEverySubMcpServer } from '@/features/mcp/server';
import { DEV_PLAN_COOKIE } from '@/features/plans/server';
import { createMySubscription } from '@/features/subscriptions/server';
import { generateId } from '@/lib/data-utils';
import { db } from '@/lib/db';
import { oauthClient, oauthConsent, session as sessionTable } from '@/lib/db/auth-schema';
import { subscriptionInvoiceTable } from '@/lib/db/invoice-schema';
import { subscriptionTable } from '@/lib/db/subscription-schema';
import { seedAccount } from '@/test/db';

const BASE_URL = ENV.BETTER_AUTH_URL;
const MCP_URL = `${new URL(BASE_URL).origin}/mcp`;
const REDIRECT_URI = 'http://127.0.0.1:43215/callback';

async function connectInMemoryMcpClient(ctx: McpAuthContext) {
  const server = createEverySubMcpServer(ctx);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  async function callTool(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content.find((block) => block.type === 'text')?.text ?? '';

    return {
      isError: Boolean(result.isError),
      text,
    };
  }

  return {
    callTool,
    async callJson<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const { isError, text } = await callTool(name, args);

      expect(isError, `Expected ${name} to succeed, got: ${text}`).toBe(false);

      return JSON.parse(text) as T;
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}

function postMcp(payload: Record<string, unknown>, options: { token?: string; headers?: Record<string, string> } = {}) {
  return handleMcpHttpRequest(
    new Request(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...options.headers,
      },
      body: JSON.stringify(payload),
    }),
  );
}

async function mintOAuthAccessToken(
  userId: string,
  scope = 'openid offline_access subscriptions:read subscriptions:write',
) {
  const sessionToken = randomBytes(32).toString('base64url');
  const now = new Date();
  await db.insert(sessionTable).values({
    id: generateId(),
    token: sessionToken,
    userId,
    expiresAt: addDays(now, 7),
    updatedAt: now,
  });
  const sig = createHmac('sha256', ENV.BETTER_AUTH_SECRET).update(sessionToken).digest('base64');
  const sessionCookie = `better-auth.session_token=${encodeURIComponent(`${sessionToken}.${sig}`)}`;

  const regRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'MCP Test Client',
        redirect_uris: [REDIRECT_URI],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    }),
  );
  const { client_id: clientId } = (await regRes.json()) as { client_id: string };

  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const authorizeParams = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope,
    resource: MCP_URL,
  });

  const authRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/authorize?${authorizeParams}`, {
      headers: { Cookie: sessionCookie },
    }),
  );
  const consentSearch = new URL(authRes.headers.get('location')!, BASE_URL).search;
  const consentRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ accept: true, oauth_query: extractSignedOAuthQuery(consentSearch) }),
    }),
  );
  const { url: callbackUrl } = (await consentRes.json()) as { url: string };
  const code = new URL(callbackUrl).searchParams.get('code')!;

  const tokenRes = await handleAuthRouteRequest(
    new Request(`${BASE_URL}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: verifier,
        resource: MCP_URL,
      }).toString(),
    }),
  );
  const tokens = (await tokenRes.json()) as { access_token: string };

  return { accessToken: tokens.access_token, clientId };
}

describe('MCP read and invoice tools', () => {
  it('returns accurate collection totals, timezone-aware projections, forward nextRenewal, and full recorded totals', async () => {
    const { userId, collectionId: personalId } = await seedAccount({ timeZone: 'America/New_York' });
    const work = await createMyCollection({ userId, name: 'Work', plan: 'pro' });
    const streaming = await createMyCategory({ userId, collectionId: personalId, name: 'Streaming', plan: 'pro' });
    const devTools = await createMyCategory({ userId, collectionId: work.id, name: 'Developer Tools', plan: 'pro' });

    // Stale schedule (2026-09-05) must project forward to 2026-10-05 rather than report a past date.
    const netflix = await createMySubscription({
      userId,
      collectionId: personalId,
      name: 'Netflix',
      iconRef: 'netflix.com',
      categoryId: streaming.id,
      costAmount: 1599,
      costFrequency: 'monthly',
      nextInvoiceDate: '2026-09-05',
      plan: 'pro',
    });
    await createMySubscription({
      userId,
      collectionId: work.id,
      name: 'GitHub Copilot',
      iconRef: 'github.com',
      categoryId: devTools.id,
      costAmount: 12000,
      costFrequency: 'yearly',
      nextInvoiceDate: '2026-10-10',
      plan: 'pro',
    });

    await db.insert(subscriptionInvoiceTable).values([
      {
        userId,
        subscriptionId: netflix.id,
        collectionId: personalId,
        name: 'Netflix',
        iconRef: 'netflix.com',
        category: 'Streaming',
        amount: 1599,
        invoiceDate: '2026-09-05',
      },
      {
        userId,
        subscriptionId: netflix.id,
        collectionId: personalId,
        name: 'Netflix',
        iconRef: 'netflix.com',
        category: 'Streaming',
        amount: 1499,
        invoiceDate: '2026-08-05',
      },
    ]);

    // 2026-10-06T02:00:00Z is still 2026-10-05 22:00 in America/New_York.
    const mcp = await connectInMemoryMcpClient({
      userId,
      clientId: 'client_1',
      scopes: new Set(['subscriptions:read']),
      plan: 'pro',
      now: () => new Date('2026-10-06T02:00:00Z'),
    });

    try {
      const collectionsRes = await mcp.callJson<{
        collectionCount: number;
        totals: { effectiveMonthlyCents: number };
      }>('list_collections');
      expect(collectionsRes).toMatchObject({
        collectionCount: 2,
        totals: { effectiveMonthlyCents: 2599 },
      });

      const filteredSubs = await mcp.callJson<{ count: number; subscriptions: { name: string }[] }>(
        'list_subscriptions',
        { collection: 'work', search: 'copilot' },
      );
      expect(filteredSubs.count).toBe(1);
      expect(filteredSubs.subscriptions[0].name).toBe('GitHub Copilot');

      const unknownArg = await mcp.callTool('list_subscriptions', { collectionId: work.id });
      expect(unknownArg.isError).toBe(true);

      const summaryRes = await mcp.callJson<{
        asOfDate: string;
        effectiveMonthlyCents: number;
        effectiveYearlyCents: number;
        nextRenewal: { name: string; date: string };
      }>('get_cost_summary', { collection: 'Personal' });
      expect(summaryRes).toMatchObject({
        asOfDate: '2026-10-05',
        effectiveMonthlyCents: 1599,
        effectiveYearlyCents: 19188,
        nextRenewal: { name: 'Netflix', date: '2026-10-05' },
      });

      const upcomingRes = await mcp.callJson<{ count: number; totalCents: number }>('list_upcoming_invoices', {
        days: 7,
      });
      expect(upcomingRes).toMatchObject({ count: 2, totalCents: 13599 });

      const monthRes = await mcp.callJson<{ range: { startDate: string; endDate: string }; count: number }>(
        'list_upcoming_invoices',
        { month: '2026-10', collection: 'Personal' },
      );
      expect(monthRes).toMatchObject({
        range: { startDate: '2026-10-05', endDate: '2026-10-31' },
        count: 1,
      });

      const recordedRes = await mcp.callJson<{ count: number; totalCents: number }>('list_recorded_invoices', {
        month: '2026-09',
        collection: 'Personal',
      });
      expect(recordedRes).toMatchObject({ count: 1, totalCents: 1599 });

      // Truncated pages still report the full matching count and total.
      const truncatedRes = await mcp.callJson<{
        count: number;
        totalMatchingCount: number;
        truncated: boolean;
        totalCents: number;
      }>('list_recorded_invoices', { limit: 1 });
      expect(truncatedRes).toMatchObject({
        count: 1,
        totalMatchingCount: 2,
        truncated: true,
        totalCents: 3098,
      });

      const subDetail = await mcp.callJson<{
        upcomingProjectedCharges: { date: string }[];
        recentRecordedInvoices: unknown[];
      }>('get_subscription', { subscriptionId: netflix.id });
      expect(subDetail.upcomingProjectedCharges.map((item) => item.date)).toEqual([
        '2026-10-05',
        '2026-11-05',
        '2026-12-05',
      ]);
      expect(subDetail.recentRecordedInvoices).toHaveLength(2);
    } finally {
      await mcp.close();
    }
  });
});

describe('MCP write tools, transactions, and cross-user isolation', () => {
  it('handles full subscription/collection lifecycle, atomic category creation, and cross-user isolation', async () => {
    const alice = await seedAccount({ timeZone: 'America/New_York' });
    const bob = await seedAccount();
    const bobSub = await createMySubscription({
      userId: bob.userId,
      collectionId: bob.collectionId,
      name: 'Bob Secret',
      iconRef: 'example.com',
      costAmount: 5000,
      costFrequency: 'monthly',
      nextInvoiceDate: '2026-11-15',
      plan: 'pro',
    });

    const rw = await connectInMemoryMcpClient({
      userId: alice.userId,
      clientId: 'client_rw',
      scopes: new Set(['subscriptions:read', 'subscriptions:write']),
      plan: 'pro',
      now: () => new Date('2026-10-05T15:00:00Z'),
    });

    try {
      const created = await rw.callJson<{
        subscription: { id: string; domain: string | null; costAmountCents: number; category: string };
      }>('create_subscription', {
        name: 'Spotify',
        costUsd: 11.99,
        costFrequency: 'monthly',
        nextInvoiceDate: '2026-10-15',
        category: 'Audio',
      });
      const sub = created.subscription;
      expect(sub).toMatchObject({
        domain: 'spotify.com',
        costAmountCents: 1199,
        category: 'Audio',
      });

      const unknownService = await rw.callJson<{ subscription: { id: string; domain: string | null } }>(
        'create_subscription',
        {
          name: 'Neighborhood Compost Club',
          costUsd: 15,
          costFrequency: 'monthly',
          nextInvoiceDate: '2026-10-20',
        },
      );
      expect(unknownService.subscription.domain).toBeNull();

      // Failed updates must not leave behind a newly created category.
      const categoriesBefore = await listMyCategories(alice.userId, alice.collectionId);
      const invalidUpdate = await rw.callTool('update_subscription', {
        subscriptionId: sub.id,
        category: 'Should Never Exist',
        costUsd: 12.999,
      });
      expect(invalidUpdate.isError).toBe(true);
      expect(await listMyCategories(alice.userId, alice.collectionId)).toHaveLength(categoriesBefore.length);

      await db.insert(subscriptionInvoiceTable).values({
        userId: alice.userId,
        subscriptionId: sub.id,
        collectionId: alice.collectionId,
        name: 'Spotify',
        iconRef: 'spotify.com',
        category: 'Audio',
        amount: 1199,
        invoiceDate: '2026-09-15',
      });

      const updated = await rw.callJson<{
        subscription: { costAmountCents: number; category: string | null };
      }>('update_subscription', {
        subscriptionId: sub.id,
        costUsd: 12.99,
        category: null,
      });
      expect(updated.subscription).toMatchObject({ costAmountCents: 1299, category: null });

      const deactivated = await rw.callJson<{ subscription: { status: string } }>('deactivate_subscription', {
        subscriptionId: sub.id,
      });
      expect(deactivated.subscription.status).toBe('inactive');

      // Reactivating without a custom date uses ctx.now (2026-10-05) and preserves 2026-10-15.
      const reactivated = await rw.callJson<{ subscription: { status: string; nextInvoiceDate: string } }>(
        'reactivate_subscription',
        { subscriptionId: sub.id },
      );
      expect(reactivated.subscription).toMatchObject({ status: 'active', nextInvoiceDate: '2026-10-15' });

      await rw.callJson('create_collection', { name: 'Business' });
      const renamed = await rw.callJson<{ collection: { name: string } }>('rename_collection', {
        collection: 'Business',
        name: 'Work',
      });
      expect(renamed.collection.name).toBe('Work');

      const sameColMove = await rw.callTool('move_subscriptions', {
        subscriptionIds: [sub.id],
        targetCollection: 'Personal',
      });
      expect(sameColMove.isError).toBe(true);
      expect(sameColMove.text).toContain('already in "Personal"');

      const moved = await rw.callJson<{ movedCount: number }>('move_subscriptions', {
        subscriptionIds: [sub.id],
        targetCollection: 'Work',
      });
      expect(moved.movedCount).toBe(1);

      const ambiguousCreate = await rw.callTool('create_subscription', {
        name: 'Notion',
        costUsd: 10,
        costFrequency: 'monthly',
        nextInvoiceDate: '2026-11-01',
      });
      expect(ambiguousCreate.isError).toBe(true);
      expect(ambiguousCreate.text).toContain('Available collections:');

      expect((await rw.callTool('get_subscription', { subscriptionId: bobSub.id })).isError).toBe(true);
      expect((await rw.callTool('update_subscription', { subscriptionId: bobSub.id, costUsd: 1 })).isError).toBe(true);
      expect(
        (await rw.callTool('move_subscriptions', { subscriptionIds: [bobSub.id], targetCollection: 'Work' })).isError,
      ).toBe(true);
      expect((await rw.callTool('delete_subscription', { subscriptionId: bobSub.id })).isError).toBe(true);

      const [bobRowAfter] = await db.select().from(subscriptionTable).where(eq(subscriptionTable.id, bobSub.id));
      expect(bobRowAfter.costAmount).toBe(5000);

      await rw.callJson('delete_subscription', { subscriptionId: sub.id });

      const remainingInvoices = await db
        .select()
        .from(subscriptionInvoiceTable)
        .where(eq(subscriptionInvoiceTable.userId, alice.userId));
      expect(remainingInvoices).toHaveLength(1);
      expect(remainingInvoices[0].subscriptionId).toBeNull();
    } finally {
      await rw.close();
    }
  });
});

describe('HTTP /mcp endpoint protocol, auth, scope challenges, and revocation', () => {
  it('handles 2026-07-28 and 2025 requests, Host checks, CORS, scope challenges, Pro gating, and revocation', async () => {
    const { userId, collectionId } = await seedAccount();
    await createMySubscription({
      userId,
      collectionId,
      name: 'Linear',
      iconRef: 'linear.app',
      costAmount: 1000,
      costFrequency: 'monthly',
      nextInvoiceDate: '2026-11-15',
      plan: 'pro',
    });

    const badHost = await handleMcpHttpRequest(
      new Request(MCP_URL, { method: 'POST', headers: { Host: 'evil.example' } }),
    );
    expect(badHost.status).toBe(403);

    const preflight = await handleMcpHttpRequest(new Request(MCP_URL, { method: 'OPTIONS' }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
    const allowedHeaders = preflight.headers.get('access-control-allow-headers') ?? '';
    expect(allowedHeaders).toContain('Mcp-Method');
    expect(allowedHeaders).toContain('Mcp-Name');
    expect(allowedHeaders).toContain('Last-Event-ID');

    const unauth = await postMcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('www-authenticate')).toContain('resource_metadata=');
    expect(unauth.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate');

    const openIdOnly = await mintOAuthAccessToken(userId, 'openid');
    const noScopeRes = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { token: openIdOnly.accessToken },
    );
    expect(noScopeRes.status).toBe(403);
    expect(noScopeRes.headers.get('www-authenticate')).toContain('error="insufficient_scope"');

    const readOnly = await mintOAuthAccessToken(userId, 'openid subscriptions:read');
    const stepUpRes = await postMcp(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'create_collection', arguments: { name: 'Blocked' } },
      },
      { token: readOnly.accessToken },
    );
    expect(stepUpRes.status).toBe(403);
    const stepUpChallenge = stepUpRes.headers.get('www-authenticate') ?? '';
    expect(stepUpChallenge).toContain('error="insufficient_scope"');
    expect(stepUpChallenge).toContain('subscriptions:write');
    expect(stepUpChallenge).toContain('resource_metadata=');

    const { accessToken, clientId } = await mintOAuthAccessToken(userId);
    const callAuthed = (payload: Record<string, unknown>, headers?: Record<string, string>) =>
      postMcp(payload, { token: accessToken, headers });

    const legacyCall = await callAuthed({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_cost_summary', arguments: { collection: 'Personal' } },
    });
    expect(legacyCall.status).toBe(200);
    expect(await legacyCall.text()).toContain('$10.00');

    const modernCall = await callAuthed(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'get_cost_summary',
          arguments: { collection: 'Personal' },
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      },
      {
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/call',
        'Mcp-Name': 'get_cost_summary',
      },
    );
    expect(modernCall.status).toBe(200);
    expect(await modernCall.text()).toContain('$10.00');

    const oversizedRes = await callAuthed({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/list',
      pad: 'x'.repeat(140 * 1024),
    });
    expect(oversizedRes.status).toBe(413);

    const freeRes = await callAuthed(
      { jsonrpc: '2.0', id: 6, method: 'tools/list' },
      { Cookie: `${DEV_PLAN_COOKIE}=free` },
    );
    expect(freeRes.status).toBe(403);

    await db.update(oauthClient).set({ disabled: true }).where(eq(oauthClient.clientId, clientId));
    expect((await callAuthed({ jsonrpc: '2.0', id: 7, method: 'tools/list' })).status).toBe(401);
    await db.update(oauthClient).set({ disabled: false }).where(eq(oauthClient.clientId, clientId));

    // A newer consent row (revoke then re-consent) must not revive pre-revocation JWTs.
    await db
      .update(oauthConsent)
      .set({ createdAt: addDays(new Date(), 1) })
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)));
    expect((await callAuthed({ jsonrpc: '2.0', id: 8, method: 'tools/list' })).status).toBe(401);
  });
});
