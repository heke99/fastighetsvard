/** Focused local browser acceptance: signing recovery, role status and saved preferences. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { requireLocalDatabaseUrl } from './lib/local-db-url.mjs';

const requireExtra = createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES ?? resolve('node_modules')}/stage-o-loader.cjs`);
const { chromium } = requireExtra('playwright-core');
const { Client } = requireExtra('pg');
function localHttp(value) {
  const url = new URL(value);
  assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1' && !url.username && !url.password && !url.search && !url.hash,
    'Stage O acceptance requires a local disposable HTTP origin.');
  return url;
}
const base = localHttp(process.env.E2E_BASE_URL);
const api = localHttp(process.env.NEXT_PUBLIC_SUPABASE_URL);
const database = requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
assert.ok(!process.env.RESEND_API_KEY?.trim(), 'External email must be disabled.');
assert.ok(!process.env.VERCEL && !process.env.VERCEL_ENV, 'Hosted environments are forbidden.');
assert.equal(process.env.EMAIL_LOG_LINKS, 'true', 'Local OTP capture must be explicitly enabled.');
const directory = process.env.FADDEBO_E2E_DIR ?? resolve('test-results/ux-e2e');
const appLog = process.env.FADDEBO_E2E_APP_LOG;
assert.ok(appLog, 'A local disabled-email application log is required.');
const fixtures = JSON.parse(readFileSync(`${directory}/fixtures.json`, 'utf8'));
for (const role of ['owner', 'applicant', 'tenant']) assert.ok(fixtures.accounts[role]?.email.endsWith('@example.invalid'), 'Synthetic accounts are required.');
const evidence = `${directory}/stage-o-evidence`;
mkdirSync(evidence, { recursive: true });
const selected = new Set(process.argv.slice(2));
const db = new Client({ connectionString: database.href });
await db.connect();
await db.query("SET TIME ZONE 'UTC'");
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const sessions = new Map(), results = [], pageErrors = [], transportEvents = [], privateCodes = new Set();
const identity = {
  startedUtc: new Date().toISOString(),
  branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(),
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  node: process.version,
  nextBuildId: readFileSync('.next/BUILD_ID', 'utf8').trim(),
  browser: browser.version(),
  environment: 'isolated-loopback-production-build',
  realEmailSent: false,
};
const sanitize = value => {
  let output = String(value);
  for (const code of privateCodes) output = output.replaceAll(code, '[local OTP]');
  return output.replace(/https?:\/\/[^\s]+/g, '[URL]').slice(0, 1800);
};
function persist() {
  writeFileSync(`${directory}/stage-o-browser-results.json`, JSON.stringify({
    ...identity, finishedUtc: new Date().toISOString(), results, pageErrors, transportEvents,
    cleanup: 'Synthetic records retained only in the disposable local database; no production mutations.',
  }, null, 2));
}
async function poll(read, predicate, label, timeout = 20000) {
  const started = Date.now();
  do {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise(resolveWait => setTimeout(resolveWait, 120));
  } while (Date.now() - started < timeout);
  throw new Error(`${label}: expected UI/database state did not arrive.`);
}
async function row(table, id) { return (await db.query(`SELECT * FROM public."${table}" WHERE id=$1`, [id])).rows[0]; }
async function insert(table, values) {
  const columns = Object.keys(values);
  return (await db.query(`INSERT INTO public."${table}" (${columns.map(column => `"${column}"`).join(',')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(',')}) RETURNING *`, Object.values(values))).rows[0];
}
async function freshSigningActor() {
  const email = `ux-otp-${randomUUID()}@example.invalid`, password = `Aa9!${randomUUID()}`;
  const response = await fetch(`${api.origin}/auth/v1/admin/users`, {
    method: 'POST', headers: { authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`, apikey: process.env.SUPABASE_SECRET_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { first_name: 'Lokal', last_name: 'Signering' } }),
  });
  assert.equal(response.status, 200, 'Create one isolated preconfirmed Auth identity without external email.');
  const auth = await response.json();
  const profile = (await db.query('SELECT id,"personId" FROM public."User" WHERE "authUserId"=$1', [auth.id])).rows[0];
  assert.ok(profile?.personId, 'The canonical Auth trigger must provision the test identity.');
  await db.query('UPDATE public."Person" SET "organizationId"=$1 WHERE id=$2', [fixtures.organizationId, profile.personId]);
  await db.query('UPDATE public."User" SET "organizationId"=$1 WHERE id=$2', [fixtures.organizationId, profile.id]);
  fixtures.accounts.applicant = { email, password, authId: auth.id, userId: profile.id, personId: profile.personId };
}
async function visit(page, path) {
  const response = await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert.equal(response?.status(), 200, 'Expected a successful document navigation.');
  await page.locator('main').getByRole('heading', { level: 1 }).first().waitFor();
  const body = await page.locator('main').innerText();
  assert.ok(!/Application error:|Internal Server Error|Ett fel uppstod vid hämtning|Sidan kunde inte hämtas|Sidan kunde inte hittas/.test(body), 'Unexpected error UI.');
  return body;
}
async function session(role) {
  if (sessions.has(role)) return sessions.get(role);
  const context = await browser.newContext({ baseURL: base.origin, viewport: { width: 1440, height: 1000 }, locale: 'sv-SE', timezoneId: 'Europe/Stockholm' });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const state = { page, context, actionRequests: 0 };
  page.on('pageerror', error => pageErrors.push({ role, message: sanitize(error.message) }));
  page.on('request', request => { if (request.method() === 'POST' && request.headers()['next-action']) state.actionRequests++; });
  page.on('requestfailed', request => transportEvents.push({ role, event: 'failed', path: new URL(request.url()).pathname, error: sanitize(request.failure()?.errorText) }));
  page.on('response', response => { if (response.status() >= 400) transportEvents.push({ role, event: 'http', status: response.status(), path: new URL(response.url()).pathname }); });
  await page.goto('/logga-in', { waitUntil: 'domcontentloaded' });
  const form = page.locator('form').filter({ has: page.getByLabel('Lösenord', { exact: true }) });
  await form.getByLabel('E-postadress', { exact: true }).fill(fixtures.accounts[role].email);
  await form.getByLabel('Lösenord', { exact: true }).fill(fixtures.accounts[role].password);
  await form.getByRole('button', { name: 'Logga in', exact: true }).click();
  await page.waitForURL(url => !url.pathname.startsWith('/logga-in'), { timeout: 30000 });
  sessions.set(role, state);
  return state;
}
async function screenshot(page, name) {
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true,
    mask: [page.locator('input[name="code"]'), page.locator('input[type="email"]'), page.locator('input[type="password"]')] });
}
async function scenario(name, run) {
  if (selected.size && !selected.has(name)) return;
  const started = Date.now();
  try {
    const assertions = await run();
    results.push({ name, result: 'PASS', ms: Date.now() - started, assertions });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, result: 'FAIL', ms: Date.now() - started, error: sanitize(error.message), stack: sanitize(error.stack) });
    console.log(`FAIL ${name}: ${sanitize(error.message)}`);
    for (const [role, { page }] of sessions) {
      await screenshot(page, `${name}-${role}-failure`).catch(() => {});
      writeFileSync(`${evidence}/${name}-${role}-failure.txt`, sanitize(await page.locator('body').innerText().catch(() => '')));
    }
  } finally {
    persist();
    for (const { context } of sessions.values()) await context.close();
    sessions.clear();
  }
}

try {
  await scenario('contract-signing-invalid-expired-resend', async () => {
    await freshSigningActor();
    const prefix = `ux-otp-${randomUUID().slice(0, 8)}`;
    await db.query('BEGIN');
    let contract;
    try {
      const unit = await insert('Unit', { organizationId: fixtures.organizationId, propertyId: fixtures.propertyId,
        unitNumber: prefix, type: 'APARTMENT', status: 'NOT_PUBLISHED', address: 'Lokal testgata 1', city: 'Teststad', rent: 7500, rooms: 2, livingArea: 55 });
      contract = await insert('Contract', { organizationId: fixtures.organizationId, unitId: unit.id,
        contractNumber: prefix, status: 'APPROVED', startDate: new Date(Date.now() + 40 * 86400000), rent: 7500 });
      await insert('ContractParty', { contractId: contract.id, personId: fixtures.accounts.applicant.personId, role: 'TENANT' });
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    const signatures = async () => (await db.query('SELECT * FROM public."ContractSignature" WHERE "contractId"=$1', [contract.id])).rows;
    const party = async () => (await db.query('SELECT * FROM public."ContractParty" WHERE "contractId"=$1 AND "personId"=$2', [contract.id, fixtures.accounts.applicant.personId])).rows[0];
    async function unsigned(label) {
      assert.equal((await signatures()).length, 0, `${label}: no signature may be persisted.`);
      assert.equal((await party()).signedAt, null, `${label}: the party must remain unsigned.`);
      assert.equal((await row('Contract', contract.id)).status, 'SENT_FOR_SIGNING');
    }
    const owner = await session('owner');
    await visit(owner.page, `/admin/avtal/${contract.id}/signering`);
    await owner.page.getByLabel('Avtalsfil', { exact: true }).setInputFiles(`${directory}/fixture.pdf`);
    await owner.page.getByRole('button', { name: 'Publicera signeringsunderlag', exact: true }).click();
    await poll(() => row('Contract', contract.id), value => value.status === 'SENT_FOR_SIGNING', 'Published real immutable PDF source');
    const applicant = await session('applicant');
    const page = applicant.page;
    await visit(page, '/mina-sidor/avtal');
    const contractCard = page.locator('li').filter({ hasText: contract.contractNumber });
    await contractCard.getByRole('link', { name: 'Signera', exact: true }).click();
    await page.waitForURL(url => url.pathname === `/mina-sidor/avtal/${contract.id}` && url.hash === '#signera');
    const fileLink = page.locator('a[href*="/signeringsunderlag/"]').first();
    const document = await applicant.context.request.get(await fileLink.getAttribute('href'));
    assert.equal(document.status(), 200);
    assert.match((await document.body()).subarray(0, 5).toString(), /^%PDF/);
    const beforeMail = readFileSync(appLog).length;
    await page.getByRole('button', { name: 'Skicka signeringskod', exact: true }).click();
    const codeInput = page.getByLabel('Sexsiffrig signeringskod', { exact: true });
    const consent = page.getByLabel('Jag har läst avtalsfilen och bilagorna och godkänner den här avtalsversionen.', { exact: true });
    const form = page.locator('form').filter({ has: codeInput });
    const challengeField = form.locator('input[name="challengeId"]');
    await codeInput.waitFor();
    await poll(() => form.getAttribute('aria-busy'), value => value === 'false', 'Initial challenge feedback settled');
    await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
    const challengeId = await challengeField.inputValue();
    const originalCode = await poll(async () => readFileSync(appLog).subarray(beforeMail).toString().match(/Din signeringskod är (\d{6})\./)?.[1], Boolean, 'Local disabled-provider OTP capture');
    privateCodes.add(originalCode);
    await unsigned('Before verification');
    const originalChallenge = await row('SigningChallenge', challengeId);
    assert.equal(originalChallenge.pendingDelivery, false);
    const challengeClock = (await db.query('SELECT CURRENT_TIMESTAMP AS "serverNow", "expiresAt"::text AS "databaseExpiry", "expiresAt" > CURRENT_TIMESTAMP AS "isValid", EXTRACT(EPOCH FROM ("expiresAt" - CURRENT_TIMESTAMP))::integer AS "secondsRemaining" FROM public."SigningChallenge" WHERE id=$1', [challengeId])).rows[0];
    assert.equal(challengeClock.isValid, true);
    await page.getByText(/^Kodens återstående giltighetstid:/).waitFor();
    const countdown = (await page.locator('#signing-expiry').innerText()).match(/(\d+):(\d{2})/);
    assert.ok(countdown, 'A fresh challenge must show its remaining validity in the non-UTC browser.');
    const displayedSeconds = Number(countdown[1]) * 60 + Number(countdown[2]);
    assert.ok(displayedSeconds > 0 && Math.abs(displayedSeconds - challengeClock.secondsRemaining) <= 3,
      'Displayed validity must agree with the authoritative database expiry.');
    const wrongCode = originalCode === '000000' ? '111111' : '000000';
    await codeInput.fill(wrongCode);
    await consent.check();
    assert.equal(await consent.isChecked(), true, 'Consent must be checked before the incorrect-code submit.');
    await page.getByRole('button', { name: 'Verifiera och signera', exact: true }).click();
    await form.getByRole('alert').filter({ hasText: 'Fel signeringskod.' }).waitFor();
    await poll(() => form.getAttribute('aria-busy'), value => value === 'false', 'Invalid code feedback settled');
    await unsigned('Incorrect code');
    assert.equal(await codeInput.inputValue(), wrongCode);
    assert.equal(await consent.isChecked(), true, 'The checked consent must remain checked after an incorrect-code response.');
    assert.equal(await challengeField.inputValue(), challengeId);
    assert.equal((await row('SigningChallenge', challengeId)).attemptCount, originalChallenge.attemptCount + 1);
    await unsigned('Incorrect code');
    await screenshot(page, 'signing-invalid-code');
    console.log('Signing checkpoint: incorrect code rejected, attempt persisted, consent and retry state retained.');

    const expired = await db.query('UPDATE public."SigningChallenge" SET "expiresAt"=CURRENT_TIMESTAMP - interval \'1 minute\' WHERE id=$1 AND "contractId"=$2 AND "personId"=$3 AND "verifiedAt" IS NULL',
      [challengeId, contract.id, fixtures.accounts.applicant.personId]);
    assert.equal(expired.rowCount, 1, 'Only the current synthetic challenge is expired.');
    await codeInput.fill(originalCode);
    await page.getByRole('button', { name: 'Verifiera och signera', exact: true }).click();
    await form.getByRole('alert').filter({ hasText: 'Signeringskoden har gått ut.' }).waitFor();
    await poll(() => form.getAttribute('aria-busy'), value => value === 'false', 'Expired code feedback settled');
    assert.equal(await codeInput.inputValue(), originalCode);
    assert.equal(await consent.isChecked(), true);
    assert.equal(await challengeField.inputValue(), challengeId);
    assert.equal((await row('SigningChallenge', challengeId)).verifiedAt, null);
    await unsigned('Expired challenge');
    await screenshot(page, 'signing-expired-code');
    console.log('Signing checkpoint: genuinely expired database challenge rejected without a signature.');

    await codeInput.fill('');
    await consent.uncheck();
    assert.equal(await form.evaluate(element => element.checkValidity()), false);
    const resend = page.getByRole('button', { name: 'Skicka ny kod', exact: true });
    assert.equal(await resend.evaluate(element => element.formNoValidate), true);
    const resendOffset = readFileSync(appLog).length;
    await resend.click();
    const newChallengeId = await poll(() => challengeField.inputValue(), value => Boolean(value) && value !== challengeId, 'Empty-field resend created a new challenge');
    await poll(() => form.getAttribute('aria-busy'), value => value === 'false', 'Resend feedback settled');
    const newCode = await poll(async () => readFileSync(appLog).subarray(resendOffset).toString().match(/Din signeringskod är (\d{6})\./)?.[1], Boolean, 'New locally captured OTP');
    privateCodes.add(newCode);
    assert.equal(await codeInput.inputValue(), '');
    assert.equal(await consent.isChecked(), false, 'A new challenge requires fresh consent.');
    const replacement = await row('SigningChallenge', newChallengeId);
    assert.equal(replacement.pendingDelivery, false);
    assert.equal(replacement.cancelledAt, null);
    assert.equal((await db.query('SELECT "expiresAt" > CURRENT_TIMESTAMP AS valid FROM public."SigningChallenge" WHERE id=$1', [newChallengeId])).rows[0].valid, true);
    assert.ok((await row('SigningChallenge', challengeId)).cancelledAt);
    await unsigned('Resend');
    console.log('Signing checkpoint: resend bypassed empty old fields, activated a new challenge and reset consent.');

    await codeInput.fill(newCode);
    const requestsBeforeMissingConsent = applicant.actionRequests;
    await page.getByRole('button', { name: 'Verifiera och signera', exact: true }).click();
    assert.equal(await consent.evaluate(element => element.validity.valueMissing), true);
    await new Promise(resolveWait => setTimeout(resolveWait, 200));
    assert.equal(applicant.actionRequests, requestsBeforeMissingConsent, 'Native required consent prevents submission.');
    await unsigned('Missing renewed consent');
    await consent.check();
    assert.equal(await form.evaluate(element => new FormData(element).get('confirm')), '1');
    await page.getByRole('button', { name: 'Verifiera och signera', exact: true }).click();
    const saved = await poll(signatures, values => values.length === 1, 'Exactly one signature after correct new code and consent');
    assert.equal(saved[0].personId, fixtures.accounts.applicant.personId);
    assert.equal(saved[0].authUserId, fixtures.accounts.applicant.authId);
    assert.equal(saved[0].contractVersionId, replacement.contractVersionId);
    assert.equal(saved[0].authenticationMethod, 'email_otp');
    assert.equal(saved[0].providerReference, newChallengeId);
    assert.equal(saved[0].evidence.challengeId, newChallengeId);
    assert.equal(saved[0].evidence.channel, 'EMAIL');
    assert.ok(saved[0].evidence.verifiedAt);
    const version = await row('ContractVersion', replacement.contractVersionId);
    assert.equal(saved[0].documentHash, version.documentHash);
    assert.ok((await party()).signedAt);
    assert.equal((await party()).signatureMethod, 'email_otp');
    assert.equal((await row('Contract', contract.id)).status, 'SIGNED');
    await poll(async () => ({ forms: await form.count(), text: await page.locator('main').innerText() }),
      value => value.forms === 0 && /Signerad/.test(value.text), 'Successful UI leaves the signing form and shows the persisted signature');
    await screenshot(page, 'signing-recovery-signed');
    await visit(page, `/mina-sidor/avtal/${contract.id}`);
    assert.equal(await page.getByLabel('Sexsiffrig signeringskod', { exact: true }).count(), 0);
    assert.equal((await signatures()).length, 1, 'Read-back must not duplicate the signature.');
    await visit(page, '/mina-sidor/avtal');
    await contractCard.getByRole('link', { name: 'Signeringsunderlag', exact: true }).click();
    await page.waitForURL(url => url.pathname === `/mina-sidor/avtal/${contract.id}` && url.hash === '#signera');
    const signedSource = await applicant.context.request.get(await page.locator('a[href*="/signeringsunderlag/"]').first().getAttribute('href'));
    assert.equal(signedSource.status(), 200);
    assert.match((await signedSource.body()).subarray(0, 5).toString(), /^%PDF/);
    return { freshChallengeCountdownMatchesDatabaseInStockholm: true, wrongCodeDenied: true, persistedAttemptIncrement: true, expiredChallengeDenied: true,
      noSignatureBeforeValidCodeAndConsent: true, emptyFieldResend: true, replacementCancelledPriorChallenge: true,
      consentRetainedOnErrors: true, consentResetForNewChallenge: true, missingConsentBlockedSubmission: true,
      exactlyOneSignature: true, authenticatedSignerVersionHashAndChallengeEvidenceMatch: true,
      finalUiSettledAndReloaded: true, overviewSigningAndSourceLinks: true, localOtpOnly: true };
  });

  await scenario('maintenance-status-role-perspectives', async () => {
    const prefix = `ux-status-${randomUUID().slice(0, 8)}`;
    const requestNumber = Number((await db.query('SELECT COALESCE(MAX("requestNumber"),800000)+1 AS n FROM public."MaintenanceRequest" WHERE "organizationId"=$1', [fixtures.organizationId])).rows[0].n);
    const request = await insert('MaintenanceRequest', { organizationId: fixtures.organizationId, propertyId: fixtures.propertyId,
      unitId: fixtures.tenantUnitId, personId: fixtures.accounts.tenant.personId, requestNumber, title: `${prefix} Statusperspektiv`,
      description: 'Ett lokalt syntetiskt ärende för rollriktiga statusetiketter.', category: 'Vatten och avlopp',
      status: 'WAITING_TENANT', priority: 'NORMAL', contactPhone: '0100000', masterKeyAllowed: false });
    await insert('MaintenanceStatusEvent', { requestId: request.id, fromStatus: 'RECEIVED', toStatus: 'WAITING_CONTRACTOR',
      changedByUserId: fixtures.accounts.owner.userId, comment: 'Lokal historikkontroll.', createdAt: new Date(Date.now() - 2000) });
    await insert('MaintenanceStatusEvent', { requestId: request.id, fromStatus: 'WAITING_CONTRACTOR', toStatus: 'WAITING_TENANT',
      changedByUserId: fixtures.accounts.owner.userId, comment: 'Lokal aktuell status.' });
    const owner = await session('owner');
    await visit(owner.page, `/admin/felanmalan?q=${prefix}`);
    assert.ok(await owner.page.getByText('Väntar på hyresgäst', { exact: true }).count());
    assert.equal(await owner.page.getByText('Väntar på dig', { exact: true }).count(), 0);
    await visit(owner.page, `/admin/felanmalan?arende=${request.id}`);
    const history = owner.page.locator('details').filter({ has: owner.page.locator('summary').filter({ hasText: /^Statushistorik/ }) });
    await history.locator('summary').click();
    assert.ok(await history.getByText('Väntar på hyresgäst', { exact: true }).isVisible());
    assert.ok(await history.getByText('Väntar på entreprenör', { exact: true }).isVisible());
    assert.equal(await owner.page.getByText('Väntar på dig', { exact: true }).count(), 0);
    await screenshot(owner.page, 'maintenance-status-staff');
    await visit(owner.page, `/admin/hyresgaster/${fixtures.accounts.tenant.personId}`);
    const personCase = owner.page.locator('li').filter({ hasText: `${prefix} Statusperspektiv` });
    assert.ok(await personCase.getByText('Väntar på hyresgäst', { exact: true }).isVisible());
    assert.equal(await personCase.getByText('Väntar på dig', { exact: true }).count(), 0);
    const tenant = await session('tenant');
    await visit(tenant.page, '/mina-sidor/felanmalan');
    const tenantCase = tenant.page.locator(`a[href="/mina-sidor/felanmalan/${request.id}"]`);
    assert.ok(await tenantCase.getByText('Väntar på dig', { exact: true }).isVisible());
    await visit(tenant.page, `/mina-sidor/felanmalan/${request.id}`);
    assert.equal(await tenant.page.getByText('Väntar på hyresgäst', { exact: true }).count(), 0);
    assert.equal(await tenant.page.getByText('Väntar på dig', { exact: true }).count(), 2);
    assert.ok(await tenant.page.getByText('Väntar på entreprenör', { exact: true }).isVisible());
    await tenant.page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await tenant.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Tenant status detail must fit a mobile viewport.');
    await screenshot(tenant.page, 'maintenance-status-tenant-mobile');
    assert.equal((await row('MaintenanceRequest', request.id)).status, 'WAITING_TENANT');
    return { staffListDetailHistoryAndPersonCard: true, tenantListDetailAndHistory: true,
      staffWaitsForTenant: true, tenantWaitsForYou: true, contractorLabelPreserved: true,
      mobileNoOverflow: true, domainStatusUnchanged: true };
  });

  await scenario('favorite-and-saved-search-recovery', async () => {
    const applicant = await session('applicant');
    const page = applicant.page;
    const personId = fixtures.accounts.applicant.personId;
    const favoriteCount = async () => (await db.query('SELECT id FROM public."Favorite" WHERE "personId"=$1 AND "listingId"=$2', [personId, fixtures.catalogListingId])).rowCount;
    await visit(page, '/');
    const cards = page.locator('article').filter({ has: page.locator(`a[href="/annons/${fixtures.catalogSlug}"]`) });
    const renderedFavoriteControls = await cards.count();
    assert.ok(renderedFavoriteControls >= 1, 'The synthetic public listing must have a real homepage card.');
    if (await favoriteCount()) {
      await cards.first().getByRole('button', { name: 'Ta bort favorit', exact: true }).click();
      await poll(favoriteCount, count => count === 0, 'Reset previous local favorite through the UI');
    }
    await poll(() => cards.getByRole('button', { name: 'Spara som favorit', exact: true }).count(), count => count === renderedFavoriteControls, 'Rendered cards show unsaved state');
    let releaseFavorite, heldFavorite = false, favoritePosts = 0;
    const holdFavorite = new Promise(resolveHold => { releaseFavorite = resolveHold; });
    const holdHandler = async route => {
      if (route.request().method() === 'POST') { favoritePosts++; heldFavorite = true; await holdFavorite; }
      await route.continue();
    };
    await page.route('**/api/auth/favorites', holdHandler);
    try {
      await cards.first().getByRole('button', { name: 'Spara som favorit', exact: true }).click();
      await poll(async () => heldFavorite, Boolean, 'Favorite request held for shared pending-state assertion');
      assert.ok((await cards.locator('button[aria-pressed]').evaluateAll(elements => elements.map(element => element.disabled))).every(Boolean));
      assert.equal(favoritePosts, 1);
    } finally { releaseFavorite(); }
    await poll(favoriteCount, count => count === 1, 'Exactly one favorite persisted');
    await poll(() => cards.locator('button[aria-pressed]').evaluateAll(elements => elements.every(element => element.getAttribute('aria-pressed') === 'true' && !element.disabled)), Boolean, 'Rendered favorite controls settle consistently');
    await page.unroute('**/api/auth/favorites', holdHandler);
    await screenshot(page, 'favorite-shared-state');
    await visit(page, '/mina-sidor/favoriter');
    const favoriteCard = page.locator('article').filter({ has: page.locator(`a[href="/annons/${fixtures.catalogSlug}"]`) });
    await favoriteCard.getByRole('button', { name: 'Ta bort favorit', exact: true }).click();
    await poll(favoriteCount, count => count === 0, 'Favorite removed through its portal control');
    await poll(() => favoriteCard.count(), count => count === 0, 'Removed favorite disappears from the rendered portal');

    const searchTag = `ux-saved-${randomUUID().slice(0, 8)}`;
    const searchPath = `/lediga-bostader?${new URLSearchParams({ q: searchTag, city: 'Teststad', sort: 'rent_asc' })}`;
    const searches = async () => (await db.query('SELECT id,criteria,"emailAlerts" FROM public."SavedSearch" WHERE "personId"=$1 AND criteria->>\'q\'=$2', [personId, searchTag])).rows;
    await visit(page, searchPath);
    await page.getByRole('button', { name: 'Spara sökning', exact: true }).click();
    const saved = await poll(searches, values => values.length === 1, 'Saved search persisted once');
    assert.equal(saved[0].criteria.city, 'Teststad');
    assert.equal(saved[0].criteria.sort, 'rent_asc');
    assert.equal(saved[0].emailAlerts, false, 'Saving search must not enable real email alerts.');
    await page.getByRole('button', { name: 'Sökningen är sparad', exact: true }).waitFor();
    const second = await applicant.context.newPage();
    second.setDefaultTimeout(20000);
    second.on('pageerror', error => pageErrors.push({ role: 'applicant-second-tab', message: sanitize(error.message) }));
    try {
      await visit(second, '/mina-sidor/bevakningar');
      await second.setViewportSize({ width: 390, height: 844 });
      const savedCard = second.locator('li').filter({ hasText: searchTag });
      assert.match(await savedCard.innerText(), /Hyresbostäder/);
      assert.match(await savedCard.innerText(), /Lägsta hyra först/);
      const rejectDelete = async route => {
        if (route.request().method() === 'DELETE') await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"local-fault-injection"}' });
        else await route.continue();
      };
      await second.route('**/api/auth/saved-searches?*', rejectDelete);
      await savedCard.getByRole('button', { name: 'Ta bort', exact: true }).click();
      await savedCard.getByRole('alert').waitFor();
      assert.equal((await searches()).length, 1, 'Failed deletion must retain the saved search.');
      assert.ok(await savedCard.getByRole('button', { name: 'Ta bort', exact: true }).isEnabled());
      assert.ok(await second.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Saved-search retry feedback must fit the mobile viewport.');
      await screenshot(second, 'saved-search-mobile-retry');
      await second.unroute('**/api/auth/saved-searches?*', rejectDelete);
      await savedCard.getByRole('button', { name: 'Ta bort', exact: true }).click();
      await poll(searches, values => values.length === 0, 'Saved-search delete retry succeeds');
      await poll(() => savedCard.count(), count => count === 0, 'Successful saved-search removal renders');
      await page.bringToFront();
      // Headless Chrome may keep both pages visible; dispatch the same visible-tab lifecycle event.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await poll(() => page.getByRole('button', { name: 'Spara sökning', exact: true }).isEnabled().catch(() => false), Boolean, 'Original search view observes deletion and becomes saveable again');
      await page.getByRole('button', { name: 'Spara sökning', exact: true }).click();
      const repeated = await poll(searches, values => values.length === 1, 'Search can be saved again after deletion');
      assert.equal(repeated[0].id, saved[0].id, 'Identical criteria use the canonical stable search identity.');
      await visit(second, '/mina-sidor/bevakningar');
      await savedCard.getByRole('button', { name: 'Ta bort', exact: true }).click();
      await poll(searches, values => values.length === 0, 'Local saved-search cleanup through the UI');
    } finally { await second.close(); }
    return { renderedFavoriteControls, favoritePendingAndState: true, oneFavoritePerPerson: true, favoritePortalRemoval: true,
      savedCriteriaReadBack: true, emailAlertsDisabled: true, failedDeleteRetainedRecordAndRetry: true,
      savedSearchMobileNoOverflow: true, visibleTabRefreshObservedDelete: true, canonicalSearchIdentityOnResave: true,
      cleanupThroughUi: true };
  });
} finally {
  persist();
  await browser.close();
  await db.end();
}
assert.ok(results.length > 0, 'No selected Stage O scenario ran.');
if (selected.size) assert.equal(results.length, selected.size, 'Every requested scenario must execute.');
assert.equal(pageErrors.length, 0, 'Browser JavaScript errors were captured.');
assert.equal(results.filter(result => result.result !== 'PASS').length, 0, 'A Stage O browser scenario failed.');
console.log(`Stage O browser acceptance: ${results.length}/${results.length} PASS; zero browser JavaScript errors; no external email.`);
