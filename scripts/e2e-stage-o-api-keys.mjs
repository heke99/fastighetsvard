/** Focused PR25 API-key acceptance for the isolated local browser harness. */
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { requireLocalDatabaseUrl } from './lib/local-db-url.mjs';

export async function runStageOApiKeyScenario({ session, visit, poll, fixtures, db }) {
  requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
  for (const name of ['E2E_BASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']) {
    const url = new URL(process.env[name]);
    assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1'
      && !url.username && !url.password && !url.search && !url.hash,
    'API-key acceptance requires isolated loopback HTTP origins.');
  }
  assert.ok(!process.env.VERCEL && !process.env.VERCEL_ENV, 'Hosted environments are forbidden.');
  assert.ok(!process.env.RESEND_API_KEY?.trim(), 'External email must be disabled.');
  assert.ok(fixtures.accounts.owner.email.endsWith('@example.invalid'), 'A synthetic owner is required.');
  const { page, context } = await session('owner');
  const prefix = `${fixtures.prefix} O-API ${randomUUID().slice(0, 8)}`;
  const cases = [
    { name: 'active', label: 'Aktiv', isActive: true, expiresAt: null, revokedAt: null, http: 200 },
    { name: 'expired', label: 'Utgången', isActive: true,
      expiresAt: new Date(Date.now() - 86400000), revokedAt: null, http: 401, code: 'expired_api_key' },
    { name: 'disabled', label: 'Avstängd', isActive: false, expiresAt: null, revokedAt: null,
      http: 401, code: 'invalid_api_key' },
    { name: 'revoked', label: 'Revokerad', isActive: true, expiresAt: null, revokedAt: new Date(),
      http: 401, code: 'invalid_api_key' },
  ];
  for (const item of cases) {
    // The credential stays in memory; the displayed prefix is deliberately unrelated.
    // Neither success nor failure evidence can expose a credential through the UI.
    const credential = `oet_${randomBytes(32).toString('base64url')}`;
    const keyHash = createHash('sha256').update(credential).digest('hex');
    const id = randomUUID();
    const name = `${prefix} ${item.name}`;
    try {
      await db.query(`INSERT INTO public."ApiKey"
        (id, "organizationId", name, "keyPrefix", "keyHash", scopes, "allowedIps", "isActive", "expiresAt", "revokedAt")
        VALUES ($1, $2, $3, 'local-fixture', $4, ARRAY['properties:read'], ARRAY[]::text[], $5, $6, $7)`,
      [id, fixtures.organizationId, name, keyHash, item.isActive, item.expiresAt, item.revokedAt]);
    } catch {
      // Database diagnostics can echo rejected parameters. Do not propagate them.
      throw new Error('The isolated API-key fixture could not be created.');
    }
    let response;
    try {
      response = await context.request.get('/api/v1/properties?per_page=1', {
        headers: { authorization: `Bearer ${credential}` }, timeout: 30000,
      });
    } catch {
      // Playwright request errors can contain headers in their call log.
      throw new Error('The isolated API-key request did not produce an HTTP response.');
    }
    assert.equal(response.status(), item.http, `API status must match the ${item.name} fixture.`);
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error('The isolated API-key response was not valid JSON.'); }
    if (item.http === 401) {
      assert.ok(payload.error?.code === item.code, `The ${item.name} fixture must be denied for its status.`);
    } else {
      assert.ok(Array.isArray(payload.data), 'The active fixture must return the documented read envelope.');
      assert.equal(payload.meta?.per_page, 1);
    }
    const usage = (await db.query('SELECT "lastUsedAt" FROM public."ApiKey" WHERE id=$1', [id])).rows[0];
    assert.equal(Boolean(usage.lastUsedAt), item.http === 200, 'Denied keys must not record successful usage.');
    await visit(page, `/admin/api-nycklar?nyckel=${id}`);
    const card = page.locator('main li').filter({ has: page.getByRole('heading', { name, exact: true }) });
    assert.equal(await card.count(), 1);
    assert.equal(await card.locator(':scope > div > span.badge').innerText(), item.label);
  }

  const createdCount = async name => Number((await db.query(
    'SELECT count(*) AS count FROM public."ApiKey" WHERE "organizationId"=$1 AND name=$2',
    [fixtures.organizationId, name],
  )).rows[0].count);
  for (const invalid of ['ip', 'scope']) {
    const name = `${prefix} rejected-${invalid}`;
    await visit(page, '/admin/api-nycklar?vy=ny');
    const form = page.locator('form').filter({ has: page.getByLabel('Namn', { exact: true }) });
    await form.getByLabel('Namn', { exact: true }).fill(name);
    await form.getByRole('checkbox', { name: /properties:read/ }).check();
    if (invalid === 'ip') {
      await form.getByLabel('Tillåtna IP-adresser (valfritt)', { exact: true }).fill('not-an-ip');
    } else {
      // A scope outside the allowlist cannot be selected in the UI; tamper with
      // the real submitted field to verify that the server independently rejects it.
      await form.locator('input[name="scopes"]').evaluate(input => { input.value = 'invalid:scope'; });
    }
    assert.equal(await createdCount(name), 0);
    try {
      await form.getByRole('button', { name: 'Skapa nyckel', exact: true }).click();
      const message = invalid === 'ip'
        ? 'IP-begränsningen innehåller en ogiltig IPv4- eller IPv6-adress.'
        : 'Ange endast behörigheter från listan.';
      await form.getByRole('alert').filter({ hasText: message }).waitFor();
      await poll(() => form.getAttribute('aria-busy'), busy => busy === 'false', 'Invalid API-key form settled');
      assert.equal(await createdCount(name), 0, 'Invalid restrictions must not create a key.');
    } finally {
      // If a regression unexpectedly creates a real local key, remove its display
      // before the parent harness can capture failure screenshots or page text.
      await page.locator('main').evaluate(main => {
        for (const code of main.querySelectorAll('code')) code.textContent = '[local value omitted]';
      }).catch(() => page.close());
    }
  }
  return { active200: true, expired401: true, disabled401: true, revoked401: true,
    exactAdminStatusLabels: true, usageOnlyForActive: true, invalidIpRejected: true,
    invalidScopeRejected: true, invalidFormsCreateNoKeys: true, credentialsExcludedFromEvidence: true };
}
