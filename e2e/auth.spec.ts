import { createHash, randomBytes } from 'node:crypto';

import { expect, test } from './fixtures';

test('signed out, the app sends you to log in and remembers where you were going', async ({ page }) => {
  await page.goto('/settings/notifications');

  await expect(page).toHaveURL(/\/login\?/);
  expect(new URL(page.url()).searchParams.get('redirect')).toBe('/settings/notifications');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});

test('signed in, the login page hands you straight to your collection', async ({ page, signInAsAccount }) => {
  const { collectionId } = await signInAsAccount();

  await page.goto('/login');

  await expect(page).toHaveURL(`/c/${collectionId}/dashboard`);
});

test('signed in, MCP OAuth authorize preserves signed queries through consent and prompt=login', async ({
  page,
  request,
  baseURL,
  signInAsAccount,
}) => {
  await signInAsAccount();

  const redirectUri = 'http://127.0.0.1:43219/oauth/callback';
  const registerRes = await request.post('/api/auth/oauth2/register', {
    data: {
      client_name: 'Claude Desktop',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  });
  expect(registerRes.status()).toBe(201);
  const { client_id: clientId } = (await registerRes.json()) as { client_id: string };

  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const resource = `${new URL(baseURL!).origin}/mcp`;

  const makeAuthorizeUrl = (extra: Record<string, string> = {}) => {
    const url = new URL('/api/auth/oauth2/authorize', baseURL);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('scope', 'openid offline_access subscriptions:read subscriptions:write');
    url.searchParams.set('resource', resource);
    url.searchParams.set('state', '12345678901234567890');
    for (const [key, value] of Object.entries(extra)) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  };

  // prompt=login keeps a signed-in user on /login with the client context instead of bouncing to /dashboard.
  await page.goto(makeAuthorizeUrl({ prompt: 'login' }));
  await expect(page).toHaveURL(/\/login\?/);
  await expect(page.getByRole('heading', { name: 'Sign in to connect.' })).toBeVisible();
  await expect(page.getByText('Claude Desktop')).toBeVisible();

  // Normal signed-in authorize lands on /oauth/consent, renders client + permissions, and redirects with code.
  let capturedCallbackUrl: string | null = null;
  await page.route(`${redirectUri}*`, async (route) => {
    capturedCallbackUrl = route.request().url();
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' });
  });

  await page.goto(makeAuthorizeUrl());
  await expect(page).toHaveURL(/\/oauth\/consent\?/);
  await expect(page.getByRole('heading', { name: 'Connect Claude Desktop' })).toBeVisible();
  await expect(page.getByText('Redirects to 127.0.0.1:43219')).toBeVisible();
  await expect(page.getByText('Read your subscriptions and spending')).toBeVisible();

  await page.getByRole('button', { name: 'Allow access' }).click();
  await expect.poll(() => capturedCallbackUrl).not.toBeNull();

  const callback = new URL(capturedCallbackUrl!);
  expect(callback.searchParams.get('code')).toBeTruthy();
  expect(callback.searchParams.get('state')).toBe('12345678901234567890');
});
