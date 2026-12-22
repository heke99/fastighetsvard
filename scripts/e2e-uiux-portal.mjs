/** Resident original-UX acceptance. The parent runner owns the isolated runtime. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const escaped = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stamp = value => new Date(value).toISOString();

export async function runUiuxPortalScenarios({ scenario, session, visit, poll, db, fixtures, evidence }) {
  const tag = () => `uiux-portal-${randomUUID().slice(0, 8)}`;
  async function row(table, id) {
    return (await db.query(`SELECT * FROM public."${table}" WHERE id=$1`, [id])).rows[0];
  }
  async function insert(table, values) {
    const columns = Object.keys(values);
    // pg otherwise serializes Date in the runner's local timezone; PostgreSQL
    // timestamp-without-zone would discard that offset and shift the fixture.
    const parameters = Object.values(values).map(value => value instanceof Date ? value.toISOString() : value);
    return (await db.query(`INSERT INTO public."${table}" (${columns.map(column => `"${column}"`).join(',')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(',')}) RETURNING *`, parameters)).rows[0];
  }
  async function assertUnavailable(response, secret) {
    const text = await response.text();
    assert.ok([403, 404].includes(response.status()) || text.includes('Sidan kunde inte hittas'), `Expected scoped denial, received ${response.status()}`);
    if (secret) assert.ok(!text.includes(secret), 'Denied response must not contain another person’s private content');
  }

  await scenario('portal-saved-search-rename-stale-criteria-replay', async () => {
    const label = tag(), { page, context } = await session('applicant');
    await visit(page, `/lediga-bostader?q=${encodeURIComponent(label)}&city=Teststad&balcony=1`);
    const createdResponse = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/saved-searches');
    await page.getByRole('button', { name: 'Spara sökning', exact: true }).click();
    const created = await createdResponse;
    assert.equal(created.status(), 201);
    const id = (await created.json()).data.id, original = await row('SavedSearch', id);
    const path = `/mina-sidor/bevakningar?redigera=${encodeURIComponent(id)}`;
    await visit(page, path);
    const stale = await context.newPage();
    try {
      await visit(stale, path);
      await page.getByLabel('Namn på sökningen', { exact: true }).fill(`${label} namn`);
      await page.getByRole('button', { name: 'Spara sökning', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('sparad') === '1');
      await page.getByRole('status').filter({ hasText: 'Din sökning har sparats.' }).waitFor();
      const renamed = await poll(() => row('SavedSearch', id), value => value?.name === `${label} namn`, 'Renamed saved search');
      assert.deepEqual(renamed.criteria, original.criteria);
      assert.equal(stamp(renamed.createdAt), stamp(original.createdAt));
      await stale.getByLabel('Namn på sökningen', { exact: true }).fill(`${label} gammal flik`);
      const conflictResponse = stale.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/api/auth/saved-searches');
      await stale.getByRole('button', { name: 'Spara sökning', exact: true }).click();
      assert.equal((await conflictResponse).status(), 409);
      await stale.getByRole('alert').filter({ hasText: 'har ändrats' }).waitFor();
      assert.equal(await stale.getByLabel('Namn på sökningen', { exact: true }).inputValue(), `${label} gammal flik`);
      assert.equal((await row('SavedSearch', id)).name, `${label} namn`);
      await stale.close();

      await visit(page, path);
      await page.getByLabel('Ort', { exact: true }).fill('Boxholm');
      await page.getByLabel('Hyra till (kr/mån)', { exact: true }).fill('12000');
      await page.getByRole('button', { name: 'Spara sökning', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('sparad') === '1');
      await page.getByRole('status').filter({ hasText: 'Din sökning har sparats.' }).waitFor();
      const changed = await poll(async () => (await db.query('SELECT * FROM public."SavedSearch" WHERE "personId"=$1 AND name=$2', [fixtures.accounts.applicant.personId, `${label} namn`])).rows[0], value => value?.criteria.city === 'Boxholm', 'Edited search criteria');
      assert.notEqual(changed.id, id, 'Canonical filter identity must change atomically');
      assert.equal(await row('SavedSearch', id), undefined);
      assert.equal(stamp(changed.createdAt), stamp(original.createdAt));
      assert.equal(changed.emailAlerts, original.emailAlerts);
      assert.equal(changed.smsAlerts, original.smsAlerts);
      assert.match(await page.locator('main').innerText(), /Boxholm/);
      assert.match(await page.locator('main').innerText(), /12[\s\u00a0]?000/);
      assert.match(await page.locator('main').innerText(), /Sparade sökningar skickar inga automatiska mejl eller SMS/i);
      const replay = await context.request.patch('/api/auth/saved-searches', { data: { id, expectedUpdatedAt: stamp(renamed.updatedAt), name: changed.name, criteria: changed.criteria } });
      assert.equal(replay.status(), 200); assert.equal((await replay.json()).data.id, changed.id);
      const other = await session('otherTenant');
      const denied = await other.context.request.patch('/api/auth/saved-searches', { data: { id: changed.id, expectedUpdatedAt: stamp(changed.updatedAt), name: 'Otillåten ändring', criteria: changed.criteria } });
      assert.equal(denied.status(), 404); assert.equal((await row('SavedSearch', changed.id)).name, changed.name);
      await page.screenshot({ path: resolve(evidence, 'portal-saved-search-completed.png'), fullPage: true });
      return { ux: ['126', '277', '278', '279', '280', '141'], savedFromActualSearchUi: true, rename: true, optimisticConflictRetainsDraft: true, atomicCriteriaIdentity: true, replay: true, foreignWriteDenied: true, emailDeliveryClaimed: false };
    } finally { if (!stale.isClosed()) await stale.close(); }
  });

  await scenario('portal-inbox-literal-search-paging-context-read-isolation', async () => {
    const label = tag(), literal = `${label} %_,()`, { page } = await session('tenant');
    const messages = (await db.query(`INSERT INTO public."Message" ("organizationId","senderPersonId","recipientPersonId",subject,body,"relatedEntityType","relatedEntityId","isImportant","createdAt")
      SELECT $1,$2,$3,$4||' '||lpad(i::text,2,'0'),CASE WHEN i=55 THEN $5 ELSE $4||' vanlig meddelandetext' END,'maintenance_request',$6,i=55,timezone('UTC',now())+i*interval '1 second'
      FROM generate_series(1,55) i RETURNING *`, [fixtures.organizationId, fixtures.accounts.owner.personId, fixtures.accounts.tenant.personId, label, literal, fixtures.requestId])).rows;
    const important = messages.find(message => message.isImportant);
    assert.ok(important);
    const unreadCount = async () => (await db.query('SELECT count(*)::int n FROM public."Message" WHERE id=ANY($1::text[]) AND "readAt" IS NULL', [messages.map(message => message.id)])).rows[0].n;
    await visit(page, `/mina-sidor/meddelanden?q=${encodeURIComponent(label)}`);
    assert.equal(await page.getByRole('heading', { level: 3, name: new RegExp(`^${escaped(label)} `) }).count(), 50);
    assert.equal(await unreadCount(), 55, 'Listing and prefetch must not mark a message read');
    await page.getByRole('link', { name: 'Nästa', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('sida') === '2');
    await poll(() => page.getByRole('heading', { level: 3, name: new RegExp(`^${escaped(label)} `) }).count(), value => value === 5, 'Inbox second page');
    assert.equal(new URL(page.url()).searchParams.get('q'), label);
    await visit(page, '/mina-sidor');
    const importantSection = page.getByRole('region', { name: 'Viktig information från oss', exact: true });
    await importantSection.getByRole('link').filter({ hasText: important.subject }).waitFor();
    assert.equal(await unreadCount(), 55);
    await visit(page, `/mina-sidor/meddelanden?q=${encodeURIComponent(literal)}`);
    assert.equal(await page.locator('main').getByRole('heading', { level: 3 }).count(), 1, 'Search punctuation is literal, including SQL wildcard characters');
    const thread = page.getByRole('link', { name: 'Visa hela konversationen', exact: true });
    await thread.click();
    await page.waitForURL(url => url.searchParams.get('arende') === fixtures.requestId);
    assert.equal(new URL(page.url()).searchParams.get('arendetyp'), 'maintenance_request');
    await page.getByRole('link', { name: 'Nästa', exact: true }).waitFor();
    await visit(page, `/mina-sidor/meddelanden?q=${encodeURIComponent(literal)}&viktigt=1&olasta=1`);
    await page.getByRole('link').filter({ has: page.getByRole('heading', { name: important.subject, exact: true }) }).click();
    await poll(() => row('Message', important.id), value => value?.readAt !== null, 'Only the opened message has a receipt');
    assert.equal(await unreadCount(), 54);
    assert.equal(await page.locator(`a[href="/mina-sidor/felanmalan/${fixtures.requestId}"]`).count(), 1);
    const back = page.getByRole('link', { name: 'Till inkorgen', exact: true });
    assert.ok((await back.getAttribute('href')).includes('viktigt=1'));
    assert.ok((await back.getAttribute('href')).includes('olasta=1'));
    const other = await session('otherTenant');
    await assertUnavailable(await other.context.request.get(`/mina-sidor/meddelanden/${important.id}`, { maxRedirects: 0 }), literal);
    await page.screenshot({ path: resolve(evidence, 'portal-inbox-opened-context.png'), fullPage: true });
    return { ux: ['058', '162', '253', '254', '255', '256', '257', '263', '264'], paged: 55, literalSearch: true, caseScope: true, unreadRemaining: 54, authorizedDeepLink: true, foreignReadDenied: true };
  });

  await scenario('portal-notification-preference-persist-and-restore', async () => {
    const { page } = await session('tenant'), original = (await row('Person', fixtures.accounts.tenant.personId)).optionalNotificationsEnabled;
    await visit(page, '/mina-sidor/profil');
    const section = page.getByRole('region', { name: 'Meddelandeinställningar', exact: true });
    const checkbox = section.getByLabel('Ta emot frivillig information i Mina sidor', { exact: true });
    assert.equal(await checkbox.isChecked(), original);
    try {
      await checkbox.setChecked(!original);
      await section.getByRole('button', { name: 'Spara meddelandeinställning', exact: true }).click();
      await poll(() => row('Person', fixtures.accounts.tenant.personId), value => value.optionalNotificationsEnabled === !original, 'Preference persisted to the actor');
      await visit(page, '/mina-sidor/profil');
      assert.equal(await checkbox.isChecked(), !original);
      assert.match(await section.innerText(), /Viktiga meddelanden.*visas alltid/);
      assert.match(await section.innerText(), /e-postbevakningar är inte aktiverade/);
      await checkbox.setChecked(original);
      await section.getByRole('button', { name: 'Spara meddelandeinställning', exact: true }).click();
      await poll(() => row('Person', fixtures.accounts.tenant.personId), value => value.optionalNotificationsEnabled === original, 'Original preference restored through UI');
      return { ux: ['262'], persistedAcrossReload: true, restored: true, optionalVsImportantExplained: true, emailDeliveryClaimed: false };
    } finally {
      // Isolated fixture hygiene, even when a browser assertion fails.
      await db.query('UPDATE public."Person" SET "optionalNotificationsEnabled"=$1 WHERE id=$2', [original, fixtures.accounts.tenant.personId]);
    }
  });

  await scenario('portal-viewing-details-calendar-cancel-confirm-promotion', async () => {
    const label = tag(), startsAt = new Date(Date.now() + 3 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000);
    const internal = `${label} INTERNAL STAFF NOTE`;
    const location = `Entrén på gården, port A · ${label}`;
    const viewing = await insert('Viewing', { organizationId: fixtures.organizationId, listingId: fixtures.catalogListingId, startsAt, endsAt, maxAttendees: 1, location, notes: internal });
    const { page } = await session('tenant');
    const findBooking = personId => db.query('SELECT * FROM public."ViewingAttendee" WHERE "viewingId"=$1 AND "personId"=$2', [viewing.id, personId]).then(result => result.rows[0]);
    await visit(page, `/annons/${fixtures.catalogSlug}`);
    await page.locator('li').filter({ hasText: location }).getByRole('button', { name: 'Boka visning', exact: true }).click();
    const booking = await poll(() => findBooking(fixtures.accounts.tenant.personId), value => value?.status === 'BOOKED', 'Booking created through listing UI');
    const applicant = await session('applicant');
    await visit(applicant.page, `/annons/${fixtures.catalogSlug}`);
    await applicant.page.locator('li').filter({ hasText: location }).getByRole('button', { name: 'Boka visning', exact: true }).click();
    const waiting = await poll(() => findBooking(fixtures.accounts.applicant.personId), value => value?.status === 'WAITLISTED', 'Full viewing creates waitlist through listing UI');
    const text = await visit(page, `/mina-sidor/visningar?bokning=${booking.id}`);
    assert.match(text, /Mötesplats: Entrén på gården, port A/); assert.ok(!text.includes(internal));
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Lägg till i kalendern (.ics)', exact: true }).click();
    const download = await downloadPromise, destination = resolve(evidence, 'portal-booked-viewing.ics');
    await download.saveAs(destination);
    const rawCalendar = readFileSync(destination, 'utf8');
    assert.ok(rawCalendar.split('\r\n').every(line => Buffer.byteLength(line, 'utf8') <= 75), 'ICS physical lines respect the 75-octet limit');
    const calendar = rawCalendar.replace(/\r\n[ \t]/g, '');
    const icsTime = date => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    assert.ok(calendar.includes(`DTSTART:${icsTime(startsAt)}`)); assert.ok(calendar.includes(`DTEND:${icsTime(endsAt)}`));
    const bookingUid = createHash('sha256').update(booking.id).digest('hex');
    assert.ok(calendar.includes(`UID:${bookingUid}@viewings.faddebo`)); assert.ok(calendar.includes('STATUS:CONFIRMED')); assert.ok(!calendar.includes(internal));
    assert.ok(calendar.includes('Entrén på gården\\, port A'));
    const waitlistedCalendar = await applicant.context.request.get(`/api/auth/viewings/${waiting.id}/calendar`);
    assert.equal(waitlistedCalendar.status(), 200); assert.match(await waitlistedCalendar.text(), /STATUS:TENTATIVE/);
    const other = await session('otherTenant');
    const denied = await other.context.request.get(`/api/auth/viewings/${booking.id}/calendar`);
    assert.equal(denied.status(), 404); assert.ok(!(await denied.text()).includes(internal));
    await page.getByRole('button', { name: 'Avboka', exact: true }).click();
    const confirm = page.getByRole('button', { name: 'Ja, avboka', exact: true });
    await poll(() => confirm.evaluate(element => element === document.activeElement), value => value, 'Cancellation confirmation receives focus');
    assert.equal((await row('ViewingAttendee', booking.id)).status, 'BOOKED');
    await page.getByRole('button', { name: 'Behåll bokningen', exact: true }).click();
    await poll(() => page.getByRole('button', { name: 'Avboka', exact: true }).evaluate(element => element === document.activeElement), value => value, 'Cancellation focus returns to trigger');
    assert.equal((await row('ViewingAttendee', booking.id)).status, 'BOOKED');
    await page.getByRole('button', { name: 'Avboka', exact: true }).click(); await confirm.click();
    await poll(() => row('ViewingAttendee', booking.id), value => value.status === 'CANCELLED', 'Booking cancelled by canonical action');
    await poll(() => row('ViewingAttendee', waiting.id), value => value.status === 'BOOKED', 'Waitlist member promoted atomically');
    await visit(page, `/mina-sidor/visningar?bokning=${booking.id}`);
    assert.match(await page.locator('main').innerText(), /inga kommande visningar/i);
    await page.screenshot({ path: resolve(evidence, 'portal-viewing-cancelled.png'), fullPage: true });
    return { ux: ['125', '274', '275', '276'], actualListingBooking: true, actualWaitlistBooking: true, actualCalendarDownload: true, utcTimes: true, internalNotesExcluded: true, waitlistTentative: true, cancelConfirmationAndFocus: true, keepUnchanged: true, atomicPromotion: true, foreignDownloadDenied: true };
  });

  async function invoiceFixture(label, options = {}) {
    return insert('Invoice', { organizationId: fixtures.organizationId, personId: fixtures.accounts.tenant.personId, contractId: fixtures.contractId, unitId: fixtures.tenantUnitId,
      invoiceNumber: label, status: 'SENT', invoiceDate: '2033-11-10T12:00:00Z', dueDate: '2033-11-30T12:00:00Z', totalAmount: 1000, paidAmount: 0, ocr: '1234567890', bankgiro: '123-4567', ...options });
  }
  await scenario('portal-invoice-period-status-and-private-download-failure', async () => {
    const label = tag();
    const unpaid = await invoiceFixture(`${label}-unpaid`, { pdfUrl: 'http://127.0.0.1/never-fetch-this.pdf', paidAmount: 125 });
    const paid = await invoiceFixture(`${label}-paid`, { status: 'PAID', paidAmount: 1000 });
    const nextMonth = await invoiceFixture(`${label}-december`, { invoiceDate: '2033-12-01T00:00:00Z' });
    const previousYear = await invoiceFixture(`${label}-previous`, { invoiceDate: '2032-11-10T00:00:00Z' });
    const { page, context } = await session('tenant');
    await visit(page, '/mina-sidor/fakturor?status=unpaid');
    await page.getByLabel('Fakturaår', { exact: true }).fill('2033');
    await page.getByLabel('Fakturamånad', { exact: true }).selectOption('11');
    await page.getByRole('button', { name: 'Visa period', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('ar') === '2033' && url.searchParams.get('manad') === '11');
    await poll(() => page.locator('main').innerText(), value => value.includes(unpaid.invoiceNumber), 'Invoice period rendered after client navigation');
    let text = await page.locator('main').innerText();
    assert.ok(text.includes(unpaid.invoiceNumber));
    for (const excluded of [paid, nextMonth, previousYear]) assert.ok(!text.includes(excluded.invoiceNumber));
    assert.match(text, /875/);
    await page.getByRole('link', { name: 'Betalda', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('status') === 'paid');
    await poll(() => page.locator('main').innerText(), value => value.includes(paid.invoiceNumber), 'Paid filter rendered');
    text = await page.locator('main').innerText(); assert.ok(!text.includes(unpaid.invoiceNumber));
    assert.equal(new URL(page.url()).searchParams.get('ar'), '2033'); assert.equal(new URL(page.url()).searchParams.get('manad'), '11');
    await page.getByRole('link', { name: 'Obetalda', exact: true }).click();
    const selection = page.getByRole('checkbox', { name: `Välj faktura ${unpaid.invoiceNumber}`, exact: true });
    await selection.check();
    const failureResponse = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/invoices/download');
    await page.getByRole('button', { name: 'Ladda ner valda (1)', exact: true }).click();
    assert.equal((await failureResponse).status(), 502, 'Local non-HTTPS URL must fail without weakening the server boundary');
    await page.getByRole('alert').filter({ hasText: 'Inget ofullständigt paket' }).waitFor();
    assert.equal(await selection.isChecked(), true); assert.equal(await selection.isEnabled(), true);
    await page.getByRole('link', {name:'Alla år', exact:true}).click();
    await page.waitForURL(url => !url.searchParams.has('ar'));
    await poll(() => page.getByLabel('Fakturamånad', {exact:true}).inputValue(), v => v === '', 'K84 clear month');
    assert.equal(await page.getByRole('button',{name:'Ladda ner valda (0)',exact:true}).isDisabled(), true);
    assert.equal(await page.locator('input[name="invoiceId"]:checked').count(), 0);
    const mixed = await context.request.post('/api/auth/invoices/download', { data: { ids: [unpaid.id, fixtures.foreignInvoiceId] } });
    assert.equal(mixed.status(), 404, 'Ownership is checked for the complete batch before PDF fetch');
    const duplicate = await context.request.post('/api/auth/invoices/download', { data: { ids: [unpaid.id, unpaid.id] } });
    assert.equal(duplicate.status(), 422);
    const noPdf = await context.request.post('/api/auth/invoices/download', { data: { ids: [paid.id] } }); assert.equal(noPdf.status(), 404);
    const other = await session('otherTenant');
    assert.equal((await other.context.request.post('/api/auth/invoices/download', { data: { ids: [unpaid.id] } })).status(), 404);
    assert.equal((await row('Invoice', unpaid.id)).pdfUrl, unpaid.pdfUrl);
    await page.screenshot({ path: resolve(evidence, 'portal-invoice-download-recoverable-error.png'), fullPage: true });

    await visit(page, `/mina-sidor/fakturor/${unpaid.id}?status=unpaid&ar=2033&manad=11&sida=2`);
    assert.match(await page.locator('main').innerText(), /Ingen separat uppgift om betalning har registrerats/);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    for (const [label, expected] of [['OCR-nummer', unpaid.ocr], ['Bankgiro', unpaid.bankgiro], ['Återstående belopp i SEK', '875,00']]) {
      const copy = page.getByRole('button', { name: `Kopiera ${label}`, exact: true });
      await copy.click();
      await copy.locator('..').getByRole('status').filter({ hasText: 'Kopierat' }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected, `Exact ${label} copied`);
    }
    const registeredAt = '2033-11-15T23:30:00Z';
    await insert('InvoiceStatusEvent', { invoiceId: unpaid.id, fromStatus: 'DRAFT', toStatus: 'SENT', source: 'uiux-local-acceptance', createdAt: registeredAt });
    const credit = await invoiceFixture(`${label}-credit`, { isCreditNote: true, creditsInvoiceId: unpaid.id, totalAmount: -125 });
    await visit(page, `/mina-sidor/fakturor/${unpaid.id}?status=unpaid&ar=2033&manad=11&sida=2`);
    const expectedUpdate = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Stockholm' }).format(new Date(registeredAt));
    const body = await page.locator('main').innerText();
    assert.ok(body.includes(`Senaste statusändring: ${expectedUpdate}`));
    assert.ok(body.includes('Ingen separat uppgift om betalning har registrerats'));
    assert.ok(!body.includes('Senaste betalningsuppgift'));
    const creditLink = page.getByRole('link', { name: credit.invoiceNumber, exact: true });
    assert.equal(await creditLink.getAttribute('href'), `/mina-sidor/fakturor/${credit.id}?status=unpaid&ar=2033&manad=11&sida=2`);
    await creditLink.click();
    await page.getByRole('heading', { name: `Kreditfaktura ${credit.invoiceNumber}`, exact: true }).waitFor();
    assert.ok(!(await page.locator('main').innerText()).includes('Att betala'));
    assert.equal(await page.getByText('OCR-nummer', {exact:true}).count(), 0);
    const originalLink = page.getByRole('link', { name: 'ursprungsfakturan', exact: true });
    assert.equal(await originalLink.getAttribute('href'), `/mina-sidor/fakturor/${unpaid.id}?status=unpaid&ar=2033&manad=11&sida=2`);
    await originalLink.click();
    await page.getByRole('heading', { name: `Faktura ${unpaid.invoiceNumber}`, exact: true }).waitFor();
    await page.screenshot({ path: resolve(evidence, 'portal-invoice-copy-history-credit-links.png'), fullPage: true });
    return { ux: ['177', '178', '179', '180', '181', '182', '187', '188'], periodAndStatus: true, remainingAmount: 875, exactClipboardValues: true, paymentStatusTimestampAndHonestFallback: true, creditAndSourceLinks: true, privateUrlRejected: true, completeBatchOwnership: true, selectionRetained: true, providerSuccess: 'Not executed: runtime public DNS EAI_AGAIN; see separate mocked UI download and independent ZIP unit evidence' };
  });

  await scenario('portal-invoice-download-receipt-mock-http-boundary', async () => {
    // This proves browser selection/download/receipt only. It deliberately does
    // not claim to exercise the server PDF provider or its guarded downloader.
    const label = tag(), first = await invoiceFixture(`${label}-one`, { pdfUrl: 'https://example.invalid/fixture-one.pdf' }), second = await invoiceFixture(`${label}-two`, { pdfUrl: 'https://example.invalid/fixture-two.pdf' });
    const { page } = await session('tenant');
    const pdf = '%PDF-1.4\n% isolated browser archive fixture\n%%EOF\n';
    const archive = execFileSync('python3', ['-c', 'import io,sys,zipfile,json\nv=json.loads(sys.argv[1]); b=io.BytesIO()\nwith zipfile.ZipFile(b,"w",zipfile.ZIP_STORED) as z:\n for n in v["names"]: z.writestr(n,v["pdf"])\nsys.stdout.buffer.write(b.getvalue())', JSON.stringify({ names: [`${first.invoiceNumber}.pdf`, `${second.invoiceNumber}.pdf`], pdf })]);
    let intercepted = null;
    const endpoint = '**/api/auth/invoices/download';
    await page.route(endpoint, async route => {
      intercepted = route.request().postDataJSON();
      await route.fulfill({ status: 200, headers: { 'content-type': 'application/zip', 'cache-control': 'private, no-store' }, body: archive });
    });
    try {
      await visit(page, '/mina-sidor/fakturor?ar=2033&manad=11');
      for (const invoice of [first, second]) await page.getByRole('checkbox', { name: `Välj faktura ${invoice.invoiceNumber}`, exact: true }).check();
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Ladda ner valda (2)', exact: true }).click();
      const download = await downloadPromise, destination = resolve(evidence, 'portal-invoice-ui-mock-download.zip');
      assert.equal(download.suggestedFilename(), 'fakturor.zip'); await download.saveAs(destination);
      assert.deepEqual(new Set(intercepted.ids), new Set([first.id, second.id]));
      assert.deepEqual(readFileSync(destination), archive);
      await page.getByRole('status').filter({ hasText: 'Paketet med 2 fakturor har hämtats' }).waitFor();
      return { ux: ['188'], evidenceClass: 'mocked HTTP download boundary: browser UI only', selectedIds: 2, actualBrowserZipDownload: true, downloadBytesMatch: true, receipt: true, realProviderE2E: false };
    } finally { await page.unroute(endpoint); }
  });

  await scenario('portal-documents-group-version-download-and-failure-help', async () => {
    const label = tag(), source = await row('Document', fixtures.documentId), contract = await row('Contract', fixtures.contractId), unit = await row('Unit', fixtures.tenantUnitId);
    const document = { organizationId: fixtures.organizationId, personId: fixtures.accounts.tenant.personId, contractId: contract.id, type: 'INFO_LETTER', title: label, fileName: source.fileName, mimeType: source.mimeType, sizeBytes: source.sizeBytes, storageKey: source.storageKey, storageBucket: source.storageBucket, sha256: source.sha256 };
    await insert('Document', { ...document, version: 1, createdAt: '2026-11-15T12:00:00Z' });
    const newest = await insert('Document', { ...document, version: 2, createdAt: '2026-11-10T12:00:00Z' });
    const missing = await insert('Document', { ...document, title: `${label} missing`, storageKey: `${fixtures.organizationId}/${fixtures.accounts.tenant.personId}/${randomUUID()}.pdf` });
    const { page, context } = await session('tenant');
    await visit(page, `/mina-sidor/dokument?q=${encodeURIComponent(label)}&typ=INFO_LETTER`);
    const group = page.getByRole('region', { name: `Dokument för avtal ${contract.contractNumber}`, exact: true });
    assert.ok((await group.getByRole('heading', { level: 2 }).innerText()).includes(unit.address));
    const cards = group.locator('li').filter({ has: page.getByRole('heading', { name: label, level: 3, exact: true }) });
    assert.equal(await cards.count(), 2);
    assert.match(await cards.nth(0).innerText(), /Version:\s*2/); assert.match(await cards.nth(1).innerText(), /Version:\s*1/);
    const downloadPromise = page.waitForEvent('download');
    await cards.nth(0).getByRole('link', { name: `Ladda ner ${label}`, exact: true }).click();
    const download = await downloadPromise, destination = resolve(evidence, 'portal-latest-document.pdf'); await download.saveAs(destination);
    assert.match(readFileSync(destination, 'utf8'), /^%PDF/);
    const unavailable = await context.request.get(`/mina-sidor/dokument/${missing.id}/fil`, { maxRedirects: 0 });
    assert.ok([404, 503].includes(unavailable.status()));
    const explanation = await unavailable.text(); assert.match(explanation, /Dokumentet kan inte öppnas/); assert.match(explanation, /Tillbaka till dina dokument/); assert.match(explanation, /Kontakta oss/);
    const other = await session('otherTenant');
    assert.equal((await other.context.request.get(`/mina-sidor/dokument/${newest.id}/fil`, { maxRedirects: 0 })).status(), 404);
    await page.getByLabel('Sök titel eller avtalsnummer', { exact: true }).fill(`${label}-no-match`);
    await page.getByRole('button', { name: 'Visa dokument', exact: true }).click(); await page.getByText('Inga dokument matchar ditt urval.', { exact: true }).waitFor();
    return { ux: ['163', '164', '183', '184', '185', '186'], authorizedHomeGroup: true, versionBeforeCreationDate: true, actualStorageDownload: true, recoverableFailureExplanation: true, foreignFileDenied: true, searchAndType: true };
  });

  await scenario('portal-contractor-today-groups-calendar-keyboard-and-scope', async () => {
    const label = tag();
    let next = Number((await db.query('SELECT COALESCE(MAX("orderNumber"),800000)+1 n FROM public."WorkOrder" WHERE "organizationId"=$1', [fixtures.organizationId])).rows[0].n);
    const createOrder = (suffix, options) => insert('WorkOrder', { organizationId: fixtures.organizationId, supplierId: fixtures.supplierId, orderNumber: next++, title: `${label} ${suffix}`, description: 'Isolerad kalenderverifiering utan personuppgifter.', status: 'BOOKED', ...options });
    const first = await createOrder('första', { scheduledAt: '2033-03-27T22:30:00Z' });
    const second = await createOrder('andra', { scheduledAt: '2033-03-28T11:30:00Z' });
    const completed = await createOrder('avslutad', { scheduledAt: '2033-03-29T11:30:00Z', status: 'DONE', completedAt: new Date(), timeReported: 1, materialsUsed: 'Inga', cost: 0 });
    const unbooked = await createOrder('ny', { status: 'OFFERED' });
    const foreign = await createOrder('annat företag', { supplierId: fixtures.otherSupplierId, scheduledAt: '2033-03-28T12:00:00Z' });
    const todayOrder = await createOrder('idag', { scheduledAt: new Date() });
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const todayCount = Number((await db.query(`SELECT count(*) n FROM public."WorkOrder" WHERE "organizationId"=$1 AND "supplierId"=$2 AND status NOT IN ('REJECTED','CANCELLED') AND ("scheduledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Stockholm')::date=$3::date`, [fixtures.organizationId, fixtures.supplierId, today])).rows[0].n);
    const dayCount = Number((await db.query(`SELECT count(*) n FROM public."WorkOrder" WHERE "organizationId"=$1 AND "supplierId"=$2 AND status NOT IN ('REJECTED','CANCELLED') AND ("scheduledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Stockholm')::date='2033-03-28'::date`, [fixtures.organizationId, fixtures.supplierId])).rows[0].n);
    assert.ok(dayCount >= 2, 'Both newly created own orders must be included in the calendar day');
    const { page } = await session('contractor');
    await visit(page, '/entreprenor');
    await page.getByRole('heading', { name: `Dagens arbetsorder (${todayCount})`, exact: true }).waitFor();
    await page.getByRole('link', { name: 'Öppna kalendern', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('dag') === today);
    await page.getByRole('heading', { level: 1, name: 'Min arbetskalender', exact: true }).waitFor();
    await poll(() => page.locator('main').innerText(), value => value.includes(todayOrder.title), 'Today agenda rendered after client navigation');
    assert.ok((await page.locator('main').innerText()).includes(todayOrder.title));
    await visit(page, '/entreprenor/kalender?manad=2033-03');
    let text = await page.locator('main').innerText();
    for (const expected of [first, second, completed]) assert.ok(text.includes(expected.title));
    assert.ok(!text.includes(foreign.title)); assert.ok(!text.includes(unbooked.title));
    const day = page.getByRole('link', { name: `2033-03-28, ${dayCount} uppdrag`, exact: true });
    await day.focus(); await page.keyboard.press('Enter');
    await page.waitForURL(url => url.searchParams.get('dag') === '2033-03-28');
    await poll(() => page.locator('main').innerText(), value => value.includes(`Uppdrag 2033-03-28 (${dayCount})`), 'Selected day agenda');
    text = await page.locator('main').innerText(); assert.ok(text.includes(first.title)); assert.ok(text.includes(second.title)); assert.ok(!text.includes(completed.title));
    assert.equal(await page.getByRole('link', { name: `2033-03-28, ${dayCount} uppdrag`, exact: true }).getAttribute('aria-current'), 'date');
    await page.screenshot({ path: resolve(evidence, 'portal-contractor-calendar-day.png'), fullPage: true });
    await page.getByRole('link').filter({ hasText: first.title }).click();
    await page.waitForURL(url => url.searchParams.get('order') === first.id);
    await page.getByRole('heading', { level: 1, name: `Arbetsorder #${first.orderNumber}`, exact: true }).waitFor();
    await visit(page, `/entreprenor?status=new&q=${encodeURIComponent(label)}`);
    text = await page.locator('main').innerText(); assert.ok(text.includes(unbooked.title)); assert.ok(!text.includes(completed.title));
    await visit(page, `/entreprenor?status=completed&q=${encodeURIComponent(label)}`);
    text = await page.locator('main').innerText(); assert.ok(text.includes(completed.title)); assert.ok(!text.includes(unbooked.title)); assert.ok(!text.includes(foreign.title));
    return { ux: ['201', '202', '203', '207'], todayCount, statusGroups: true, swedishMidnightBoundary: true, keyboardDayNavigation: true, selectedDay: dayCount, twoNewOwnDayOrders: true, supplierIsolation: true, detailLink: true };
  });

  async function freshContract(status, roles) {
    const label = tag();
    await db.query('BEGIN');
    try {
      const unit = await insert('Unit', { organizationId: fixtures.organizationId, propertyId: fixtures.propertyId, unitNumber: label, type: 'APARTMENT', status: status === 'ACTIVE' ? 'RENTED' : 'NOT_PUBLISHED', address: `Lokal avtalsgata ${label}`, city: 'Teststad', rent: 7500 });
      const contract = await insert('Contract', { organizationId: fixtures.organizationId, unitId: unit.id, contractNumber: label, status, startDate: new Date(Date.now() + (status === 'ACTIVE' ? -30 : 40) * 86400000).toISOString().slice(0, 10), rent: 7500, noticePeriodMonths: 3 });
      for (const [index, role] of roles.entries()) await insert('ContractParty', { contractId: contract.id, personId: fixtures.accounts[role].personId, role: index === 0 ? 'TENANT' : 'CO_TENANT' });
      await db.query('COMMIT'); return contract;
    } catch (error) { await db.query('ROLLBACK'); throw error; }
  }
  async function publishSigningSource(contractId) {
    const owner = await session('owner');
    await visit(owner.page, `/admin/avtal/${contractId}/signering`);
    await owner.page.getByLabel('Avtalsfil', { exact: true }).setInputFiles(resolve(dirname(evidence), 'fixture.pdf'));
    await owner.page.getByRole('button', { name: 'Publicera signeringsunderlag', exact: true }).click();
    await poll(() => row('Contract', contractId), value => value.status === 'SENT_FOR_SIGNING', 'Fresh immutable signing source published', 30000);
  }
  async function withSigningQuota(roles, count, run) {
    const saved = [];
    try {
      for (const role of roles) {
        const subject = fixtures.accounts[role].personId;
        const previous = (await db.query('SELECT scope,subject,"bucketStartedAt"::text,"requestCount","updatedAt"::text FROM public."RateLimitBucket" WHERE scope=$1 AND subject=$2', ['signing_otp_issue', subject])).rows[0];
        saved.push({ subject, previous });
        await db.query(`INSERT INTO public."RateLimitBucket"(scope,subject,"bucketStartedAt","requestCount","updatedAt") VALUES('signing_otp_issue',$1,timezone('UTC',now()),$2,timezone('UTC',now())) ON CONFLICT(scope,subject) DO UPDATE SET "bucketStartedAt"=EXCLUDED."bucketStartedAt","requestCount"=EXCLUDED."requestCount","updatedAt"=EXCLUDED."updatedAt"`, [subject, count]);
      }
      return await run();
    } finally {
      for (const { subject, previous } of saved) {
        if (previous) await db.query(`INSERT INTO public."RateLimitBucket"(scope,subject,"bucketStartedAt","requestCount","updatedAt") VALUES($1,$2,$3,$4,$5) ON CONFLICT(scope,subject) DO UPDATE SET "bucketStartedAt"=EXCLUDED."bucketStartedAt","requestCount"=EXCLUDED."requestCount","updatedAt"=EXCLUDED."updatedAt"`, [previous.scope, subject, previous.bucketStartedAt, previous.requestCount, previous.updatedAt]);
        else await db.query('DELETE FROM public."RateLimitBucket" WHERE scope=$1 AND subject=$2', ['signing_otp_issue', subject]);
      }
    }
  }

  await scenario('portal-signing-local-otp-partial-complete-receipt', async () => {
    const logPath = process.env.FADDEBO_E2E_APP_LOG;
    assert.ok(logPath, 'Runtime must supply its current private disabled-email application log');
    assert.ok(!process.env.RESEND_API_KEY?.trim(), 'This test must never send external email');
    const contract = await freshContract('APPROVED', ['applicant', 'tenant']);
    await publishSigningSource(contract.id);
    const receipts = [], reloadedReceipts = [];
    await withSigningQuota(['applicant', 'tenant'], 0, async () => {
      for (const [index, role] of ['applicant', 'tenant'].entries()) {
        const { page, context } = await session(role);
        await visit(page, `/mina-sidor/avtal/${contract.id}`);
        const termsFirst = await page.evaluate(() => {
          const terms = document.getElementById('villkor'), form = document.querySelector('button[value="request_code"]');
          return Boolean(terms && form && (terms.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING));
        });
        assert.equal(termsFirst, true, 'Contract terms must precede actionable signing controls');
        const fileLink = page.locator('a[href*="/signeringsunderlag/"]').first();
        const document = await context.request.get(await fileLink.getAttribute('href'));
        assert.equal(document.status(), 200); assert.equal((await document.body()).subarray(0, 5).toString(), '%PDF-');
        const offset = readFileSync(logPath).length;
        await page.getByRole('button', { name: 'Skicka signeringskod', exact: true }).click();
        const codeInput = page.getByLabel('Sexsiffrig signeringskod', { exact: true });
        await codeInput.waitFor({ timeout: 30000 });
        const code = await poll(async () => readFileSync(logPath).subarray(offset).toString().match(/Din engångskod: (\d{6})\b/)?.[1], Boolean, 'Code captured only from disabled local email transport');
        assert.equal(await codeInput.getAttribute('inputmode'), 'numeric');
        assert.equal(await codeInput.getAttribute('autocomplete'), 'one-time-code');
        await page.locator('#signing-expiry').filter({ hasText: 'Kodens återstående giltighetstid' }).waitFor();
        assert.match(await page.getByText(/^Kod skickad till /).innerText(), /••••/);
        const consent = page.getByLabel('Jag har läst avtalsfilen och bilagorna och godkänner den här avtalsversionen.', { exact: true });
        await consent.check();
        if (index === 0) {
          const incorrect = code === '000000' ? '111111' : '000000';
          await codeInput.fill(incorrect);
          await page.getByRole('button', { name: 'Verifiera och signera', exact: true }).click();
          await page.getByRole('alert').first().waitFor();
          assert.equal(await codeInput.inputValue(), incorrect); assert.equal(await consent.isChecked(), true);
          assert.equal((await db.query('SELECT count(*)::int n FROM public."ContractSignature" WHERE "contractId"=$1', [contract.id])).rows[0].n, 0);
        }
        await codeInput.fill(code);
        if (index === 0) {
          const challengeId = await page.locator('input[name="challengeId"]').inputValue();
          const beforeExpiry = await row('SigningChallenge', challengeId), savedCookies = await context.cookies();
          let reauthenticated = false;
          try {
            await context.clearCookies();
            await page.getByRole('button', { name: 'Verifiera och signera', exact: true }).click();
            await page.getByRole('alert').filter({ hasText: 'Inloggning krävs.' }).waitFor();
            assert.equal(await codeInput.inputValue(), code); assert.equal(await consent.isChecked(), true);
            assert.equal(await page.locator('input[name="challengeId"]').inputValue(), challengeId);
            assert.equal((await row('SigningChallenge', challengeId)).attemptCount, beforeExpiry.attemptCount);
            assert.equal((await db.query('SELECT count(*)::int n FROM public."ContractSignature" WHERE "contractId"=$1', [contract.id])).rows[0].n, 0);
            const recovery = page.getByRole('link', { name: 'Logga in i en ny flik', exact: true });
            assert.equal(await recovery.getAttribute('target'), '_blank');
            await page.screenshot({ path: resolve(evidence, 'portal-signing-session-expiry-retained.png'), fullPage: true, mask: [codeInput] });
            const loginTab = await context.newPage();
            try {
              await loginTab.goto(await recovery.getAttribute('href'), { waitUntil: 'domcontentloaded' });
              const loginForm = loginTab.locator('form').filter({ has: loginTab.getByLabel('Lösenord', { exact: true }) });
              await loginForm.getByLabel('E-postadress', { exact: true }).fill(fixtures.accounts[role].email);
              await loginForm.getByLabel('Lösenord', { exact: true }).fill(fixtures.accounts[role].password);
              await loginForm.getByRole('button', { name: 'Logga in', exact: true }).click();
              await loginTab.waitForURL(url => !url.pathname.startsWith('/logga-in'), { waitUntil: 'domcontentloaded' });
              await loginTab.locator('main h1').first().waitFor();
              reauthenticated = true;
            } finally { await loginTab.close(); }
            assert.equal(await codeInput.inputValue(), code); assert.equal(await consent.isChecked(), true);
          } finally {
            if (!reauthenticated) await context.addCookies(savedCookies);
          }
        }
        await page.getByRole('button', { name: 'Verifiera och signera', exact: true }).click();
        const expected = index === 0 ? 'PARTIALLY_SIGNED' : 'SIGNED';
        await poll(() => row('Contract', contract.id), value => value.status === expected, `Canonical ${expected} after own OTP`, 30000);
        await poll(async () => (await db.query('SELECT "signedAt" FROM public."ContractParty" WHERE "contractId"=$1 AND "personId"=$2', [contract.id, fixtures.accounts[role].personId])).rows[0], value => Boolean(value?.signedAt), 'Own party signature persisted');
        const person = await row('Person', fixtures.accounts[role].personId);
        const ownParty = page.getByRole('region', { name: 'Avtalsparter', exact: true }).locator('li').filter({ has: page.getByText(`${person.firstName} ${person.lastName}`, { exact: true }) });
        await poll(() => ownParty.innerText(), value => /Signerad/.test(value), 'Own party status rendered after signing');
        const receipt = await page.getByRole('status').filter({ hasText: /Din verifierade signatur har registrerats|Du har signerat/ }).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
        receipts.push(receipt);
        const signatures = (await db.query('SELECT "personId" FROM public."ContractSignature" WHERE "contractId"=$1', [contract.id])).rows;
        assert.equal(signatures.length, index + 1);
        if (index === 0) {
          assert.equal((await db.query('SELECT "signedAt" FROM public."ContractParty" WHERE "contractId"=$1 AND "personId"=$2', [contract.id, fixtures.accounts.tenant.personId])).rows[0].signedAt, null);
          assert.match(await page.locator('main').innerText(), /Delvis signerat|Väntar på signatur/);
        }
        await page.screenshot({ path: resolve(evidence, index === 0 ? 'portal-signing-own-partial.png' : 'portal-signing-completed.png'), fullPage: true });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await poll(() => ownParty.innerText(), value => /Signerad/.test(value), 'Own signature status restored after full reload');
        reloadedReceipts.push(await page.getByRole('status').filter({ hasText: /Du har signerat/ }).first().waitFor({ timeout: 5000 }).then(() => true, () => false));
        const owner = await session('owner');
        await visit(owner.page, `/admin/avtal/${contract.id}/signering`);
        const staffParties = owner.page.getByRole('region', { name: 'Signering per avtalspart', exact: true });
        for (const signer of ['applicant', 'tenant']) {
          const partyPerson = await row('Person', fixtures.accounts[signer].personId);
          const partyRow = staffParties.locator('li').filter({ hasText: `${partyPerson.firstName} ${partyPerson.lastName}` });
          assert.match(await partyRow.innerText(), signer === 'applicant' || index === 1 ? /Signerade / : /Väntar på signatur/);
        }
        if (index === 0) {
          await owner.page.getByRole('heading', { name: 'Delvis signerat', exact: true }).waitFor();
          assert.match(await owner.page.locator('main').innerText(), /övriga signaturer inväntas/);
        } else await owner.page.getByRole('button', { name: 'Kontrasignera avtalet', exact: true }).waitFor();
        await owner.page.screenshot({ path: resolve(evidence, index === 0 ? 'portal-signing-staff-partial.png' : 'portal-signing-staff-completed.png'), fullPage: true });
      }
    });
    assert.deepEqual(receipts, [true, true], 'Each own-signature receipt must survive the real server revalidation');
    assert.deepEqual(reloadedReceipts, [true, true], 'Each own-signature receipt must survive a full page reload');
    return { ux: ['098', '222', '223', '224', '225', '226', '228', '229', '230', '231', '141'], actualLocalOtp: true, externalEmailDelivery: false, immutableSourceDownloaded: true, invalidCodePreserved: true, expiredSessionCodeConsentAndChallengeRetained: true, reauthenticatedInSeparateTab: true, actualPartySignatures: 2, partialThenSigned: true, staffPerPartyAndNextStepVerified: true, ownReceiptsAfterRevalidation: receipts, ownReceiptsAfterReload: reloadedReceipts };
  });

  await scenario('portal-signing-authoritative-resend-quota', async () => {
    const contract = await freshContract('APPROVED', ['applicant']); await publishSigningSource(contract.id);
    return withSigningQuota(['applicant'], 5, async () => {
      const personId = fixtures.accounts.applicant.personId, { page } = await session('applicant');
      const priorCount = (await db.query('SELECT count(*)::int n FROM public."SigningChallenge" WHERE "contractId"=$1', [contract.id])).rows[0].n;
      const expectedRetry = (await db.query(`SELECT ("bucketStartedAt" AT TIME ZONE 'UTC')+interval '600 seconds' AS retry FROM public."RateLimitBucket" WHERE scope='signing_otp_issue' AND subject=$1`, [personId])).rows[0].retry;
      const expectedLabel = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Stockholm' }).format(expectedRetry);
      await visit(page, `/mina-sidor/avtal/${contract.id}`);
      await page.getByRole('button', { name: 'Skicka signeringskod', exact: true }).click();
      await page.getByRole('alert').first().waitFor();
      const availability = page.locator('#signing-resend'); await availability.waitFor();
      assert.ok((await availability.innerText()).includes(expectedLabel), 'Resend time must match the existing database quota window');
      assert.match(await availability.innerText(), /Återstår \d+:\d{2}/);
      assert.equal(await page.getByRole('button', { name: 'Skicka signeringskod', exact: true }).isDisabled(), true);
      assert.equal((await db.query('SELECT count(*)::int n FROM public."SigningChallenge" WHERE "contractId"=$1', [contract.id])).rows[0].n, priorCount);
      assert.equal((await db.query('SELECT "requestCount" FROM public."RateLimitBucket" WHERE scope=$1 AND subject=$2', ['signing_otp_issue', personId])).rows[0].requestCount, 6);
      await page.screenshot({ path: resolve(evidence, 'portal-signing-quota-countdown.png'), fullPage: true });
      return { ux: ['227'], actualRateLimit: '5 requests per600seconds', databaseResetDisplayed: true, blockedRequestCreatesNoChallenge: true, externalEmailDelivery: false };
    });
  });

  await scenario('portal-termination-returned-error-retention-and-review-status', async () => {
    const contract = await freshContract('ACTIVE', ['tenant']), { page } = await session('tenant');
    await visit(page, `/mina-sidor/avtal/${contract.id}`);
    const date = page.getByLabel('Önskat utflyttningsdatum', { exact: true }), reason = page.getByLabel('Anledning (valfritt)', { exact: true });
    const selectedDate = await date.getAttribute('min'), reasonText = `${tag()} Flyttar till en annan bostad.`;
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(selectedDate));
    await date.fill(selectedDate); await reason.fill(reasonText);
    const consent = page.getByLabel('Jag förstår att uppsägningen registreras för granskning och att avtalet fortsätter gälla under uppsägningstiden.', { exact: true });
    await consent.check();
    assert.match(await page.locator('main').innerText(), /Din uppsägningsbegäran/);
    const form = page.locator('form').filter({ has: date }), key = form.locator('input[name="idempotencyKey"]'), validKey = await key.inputValue();
    await key.evaluate(node => { node.value = 'invalid-local-acceptance-key'; });
    await form.getByRole('button', { name: 'Skicka uppsägning', exact: true }).click();
    await form.getByRole('alert').filter({ hasText: 'idempotensnyckel' }).waitFor();
    assert.equal(await date.inputValue(), selectedDate); assert.equal(await reason.inputValue(), reasonText); assert.equal(await consent.isChecked(), true);
    assert.equal((await db.query('SELECT count(*)::int n FROM public."Termination" WHERE "contractId"=$1', [contract.id])).rows[0].n, 0);
    await page.screenshot({ path: resolve(evidence, 'portal-termination-retained-on-returned-error.png'), fullPage: true });
    await key.evaluate((node, value) => { node.value = value; }, validKey);
    await form.getByRole('button', { name: 'Skicka uppsägning', exact: true }).click();
    const rows = await poll(async () => (await db.query('SELECT * FROM public."Termination" WHERE "contractId"=$1', [contract.id])).rows, value => value.length === 1, 'One actual termination review request');
    assert.equal(rows[0].status, 'REQUESTED'); assert.equal(rows[0].reason, reasonText);
    assert.equal((await row('Contract', contract.id)).status, 'ACTIVE');
    await poll(() => page.locator('main').innerText(), value => /registrerad för granskning|Väntar på bekräftelse/.test(value), 'Visible review status after successful submission');
    await visit(page, `/mina-sidor/avtal/${contract.id}`);
    assert.match(await page.locator('main').innerText(), /Föreslaget slutdatum/); assert.match(await page.locator('main').innerText(), /Väntar på bekräftelse/);
    await page.screenshot({ path: resolve(evidence, 'portal-termination-awaiting-review.png'), fullPage: true });
    return { ux: ['233', '234', '235', '141'], realReturnedValidationError: true, retainedDateReasonConsent: true, zeroWritesBeforeValidRetry: true, requestCount: 1, contractRemainsActive: true, persistentReviewStatus: true };
  });
}
