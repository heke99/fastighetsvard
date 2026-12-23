/** Focused PR25 acceptance, called only by the isolated local browser harness. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { requireLocalDatabaseUrl } from './lib/local-db-url.mjs';

export async function runStageOWorkOrderScenario({ session, visit, poll, row, fixtures, db, evidence }) {
  requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
  for (const name of ['E2E_BASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']) {
    const url = new URL(process.env[name]);
    assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1'
      && !url.username && !url.password && !url.search && !url.hash,
    'Work-order acceptance requires isolated loopback HTTP origins.');
  }
  assert.ok(!process.env.VERCEL && !process.env.VERCEL_ENV, 'Hosted environments are forbidden.');
  assert.ok(!process.env.RESEND_API_KEY?.trim(), 'External email must be disabled.');
  for (const role of ['contractor', 'manager', 'owner']) {
    assert.ok(fixtures.accounts[role]?.email.endsWith('@example.invalid'), 'Synthetic accounts are required.');
  }

  const request = await row('MaintenanceRequest', fixtures.requestId);
  const excludedBefore = await row('WorkOrder', fixtures.excludedWorkOrderId);
  assert.equal(request.organizationId, fixtures.organizationId);
  assert.ok(request.title.startsWith(fixtures.prefix), 'Only the synthetic request may receive an order.');
  assert.equal(excludedBefore.organizationId, fixtures.organizationId);
  assert.notEqual(excludedBefore.supplierId, fixtures.supplierId);

  // January is Swedish standard time: 09:30 UTC must be shown as 10:30.
  // Choosing next year guarantees a future slot independently of the run date.
  const bookingYear = new Date().getUTCFullYear() + 1;
  const scheduledAt = new Date(Date.UTC(bookingYear, 0, 15, 9, 30));
  const expectedSwedishInput = `${bookingYear}-01-15T10:30`;
  const title = `${fixtures.prefix} O-omprov ${randomUUID().slice(0, 8)}`;
  const { rows: [order] } = await db.query(`
    INSERT INTO public."WorkOrder"
      ("organizationId", "requestId", "supplierId", "assigneeUserId", "orderNumber",
       "status", "priority", "title", "description", "scheduledAt")
    SELECT $1, $2, $3, $4, COALESCE(MAX("orderNumber"), 800000) + 1,
      'OFFERED', 'NORMAL', $5, 'Lokalt omprov av svensk bokningstid och decimalrapport.', $6
    FROM public."WorkOrder" WHERE "organizationId" = $1
    RETURNING *`, [fixtures.organizationId, fixtures.requestId, fixtures.supplierId,
    // The column stores UTC without a zone. pg serializes a Date in process-local
    // time, whose offset PostgreSQL ignores for this column; bind the UTC text.
    fixtures.accounts.manager.userId, title, scheduledAt.toISOString()]);
  assert.equal(order.status, 'OFFERED');
  assert.equal(order.assigneeUserId, fixtures.accounts.manager.userId);
  assert.notEqual(order.id, fixtures.workOrderId, 'A completed historical fixture must not be reused.');
  const current = () => row('WorkOrder', order.id);
  const readBookingInstant = async () => (await db.query(
    'SELECT ("scheduledAt" AT TIME ZONE \'UTC\') AS instant FROM public."WorkOrder" WHERE id=$1',
    [order.id],
  )).rows[0].instant.toISOString();
  assert.equal(await readBookingInstant(), scheduledAt.toISOString());

  const { page, context } = await session('contractor');
  await visit(page, `/entreprenor?status=all&q=${encodeURIComponent(title)}`);
  assert.ok((await page.locator('main').innerText()).includes(title));
  assert.ok(!(await page.locator('main').innerText()).includes(excludedBefore.title));
  const denied = await context.request.get(`/entreprenor?order=${fixtures.excludedWorkOrderId}`);
  const deniedBody = await denied.text();
  assert.ok([403, 404].includes(denied.status()) || deniedBody.includes('Sidan kunde inte hittas'),
    'An order assigned to another supplier must be unavailable.');
  assert.ok(!deniedBody.includes(excludedBefore.title));

  await page.setViewportSize({ width: 390, height: 844 });
  await visit(page, `/entreprenor?order=${order.id}`);
  const header = page.locator('header').first();
  for (const control of [header.getByRole('link', { name: 'Mina arbetsorder', exact: true }),
    header.getByRole('button', { name: 'Logga ut', exact: true })]) {
    assert.equal(await control.isVisible(), true);
    const bounds = await control.boundingBox();
    assert.ok(bounds && bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= 390,
      'Contractor header controls must fit the viewport and have a touch target.');
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    'The contractor header and order must fit a 390px viewport.');
  await page.screenshot({ path: `${evidence}/stage-o-contractor-mobile-header.png`, fullPage: true });

  const path = `/entreprenor?order=${order.id}`;
  async function transition(status, label) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await poll(current, value => value.status === status, `Fresh contractor order ${status}`);
    await visit(page, path);
  }
  await page.getByRole('combobox', { name: 'Nästa steg', exact: true }).selectOption('ACCEPTED');
  await transition('ACCEPTED', 'Acceptera uppdraget');
  await page.getByRole('combobox', { name: 'Nästa steg', exact: true }).selectOption('BOOKED');
  const booking = page.getByLabel('Datum och tid (svensk tid)', { exact: true });
  assert.equal(await booking.inputValue(), expectedSwedishInput,
    'The existing UTC schedule must be prefilled in Swedish time.');
  // Submit the untouched prefilled value; a fill here would hide the regression.
  await transition('BOOKED', 'Boka tid');
  assert.equal(await readBookingInstant(), scheduledAt.toISOString());
  await page.getByRole('combobox', { name: 'Nästa steg', exact: true }).selectOption('IN_PROGRESS');
  await transition('IN_PROGRESS', 'Påbörja arbete');
  await page.getByRole('combobox', { name: 'Nästa steg', exact: true }).selectOption('DONE');
  await page.getByLabel('Arbetad tid (timmar)', { exact: true }).fill('1,5');
  await page.getByLabel('Kostnad (kr, valfritt)', { exact: true }).fill('750,50');
  await page.getByLabel('Material (valfritt)', { exact: true }).fill('Ny packning');
  const notes = 'Packningen bytt, läckaget borta. Lokalt O-omprov.';
  await page.getByLabel('Utfört arbete och kvarstående åtgärder', { exact: true }).fill(notes);
   assert.equal(await page.getByRole('button',{name:'Skicka färdigrapport',exact:true}).isEnabled(),false);
   await page.getByRole('checkbox',{name:'Jag har granskat rapporten och vill lämna den till förvaltningen.',exact:true}).check();
   assert.equal(await page.getByRole('button',{name:'Skicka färdigrapport',exact:true}).isEnabled(),true);
  await transition('DONE', 'Skicka färdigrapport');
  const report = await current();
  assert.equal(Number(report.timeReported), 1.5);
  assert.equal(Number(report.cost), 750.5);
  assert.equal(report.materialsUsed, 'Ny packning');
  assert.equal(report.notes, notes);
  assert.ok(report.completedAt);
  assert.equal(report.approvedAt, null);
  assert.equal(report.supplierId, fixtures.supplierId);
  assert.equal(report.assigneeUserId, fixtures.accounts.manager.userId);
  assert.equal(await readBookingInstant(), scheduledAt.toISOString());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  const owner = await session('owner');
  await visit(owner.page, `/admin/arbetsorder?order=${order.id}`);
  await owner.page.getByRole('combobox', { name: 'Nästa steg', exact: true }).selectOption('APPROVED');
  await owner.page.getByRole('button', { name: 'Godkänn arbetet', exact: true }).click();
  const approved = await poll(current, value => value.status === 'APPROVED', 'Staff approves the new contractor report');
  assert.equal(approved.approvedByUserId, fixtures.accounts.owner.userId);
  assert.ok(approved.approvedAt);
  assert.equal(Number(approved.timeReported), 1.5);
  assert.equal(Number(approved.cost), 750.5);
  await visit(page, path);
  assert.match(await page.locator('main').innerText(), /godkänt|Godkänd/);
  const excludedAfter = await row('WorkOrder', fixtures.excludedWorkOrderId);
  assert.deepEqual(excludedAfter, excludedBefore, 'The other supplier\'s order must remain unchanged.');
  await page.screenshot({ path: `${evidence}/stage-o-contractor-approved.png`, fullPage: true });
  return { freshOrder: true, supplierBoundary: true, internalAssigneeRetained: true,
    untouchedSwedishPrefill: true, utcSchedulePreserved: true, decimalCommaTimeAndCost: true,
    reportPersistedBeforeApproval: true, ownerApproval: true, mobileHeaderTouchTargetsAndNoOverflow: true };
}
