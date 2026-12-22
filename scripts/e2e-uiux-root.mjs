import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/** Root-owned original UX acceptance. The orchestrator permits only isolated local services. */
export async function runUiuxRootScenarios({ scenario, session, visit, poll, db, fixtures, evidence }) {
  const tag = () => `uiux-root-${randomUUID().slice(0, 8)}`;
  async function freshUnit(label) {
    return (await db.query(`INSERT INTO public."Unit" ("organizationId","propertyId","unitNumber",type,status,address,city,rent,description) VALUES ($1,$2,$3,'APARTMENT','NOT_PUBLISHED',$4,'Teststad',8500,$5) RETURNING *`, [fixtures.organizationId, fixtures.propertyId, label, `Lokal provgata ${label}`, 'En lokal testbeskrivning från objektet som ska följa med till annonsutkastet.'])).rows[0];
  }
  await scenario('root-listing-prefill-upload-publish-copy', async () => {
    const unit = await freshUnit(tag());
    const { page } = await session('owner');
    await visit(page, `/admin/annonser?vy=ny&objekt=${unit.id}`);
    assert.equal(await page.getByLabel('Beskrivning', { exact: true }).inputValue(), unit.description);
    assert.equal(await page.getByLabel('Hyra (kr/mån)', { exact: true }).inputValue(), '8500');
    const title = `${unit.unitNumber} annons`;
    await page.getByLabel('Rubrik', { exact: true }).fill(title);
    await page.getByLabel('Hyra (kr/mån)', { exact: true }).fill('8900');
    await page.getByLabel('Kategori', { exact: true }).selectOption('SALE');
    assert.equal(await page.locator('input[name="rent"]').count(), 0);
    await page.getByLabel('Pris (kr)', { exact: true }).fill('1600000');
    await page.getByLabel('Kategori', { exact: true }).selectOption('RENTAL');
    assert.equal(await page.getByLabel('Hyra (kr/mån)', { exact: true }).inputValue(), '8900');
    assert.equal(await page.getByLabel('Rubrik', { exact: true }).inputValue(), title);
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route('**/storage/v1/object/upload/sign/**', async route => { await hold; await route.continue(); });
    try {
      await page.getByLabel('Bilder på objektet', { exact: true }).setInputFiles({ name: 'lokal-provbild.png', mimeType: 'image/png', buffer: readFileSync(resolve(dirname(evidence), 'fixture.png')) });
      await page.getByRole('img', { name: 'Förhandsvisning: lokal-provbild.png', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Skapa annons (utkast)', exact: true }).click();
      await page.getByRole('progressbar', { name: 'Laddar upp lokal-provbild.png', exact: true }).waitFor();
      assert.equal(await page.getByLabel('Bilder på objektet', { exact: true }).isDisabled(), true);
    } finally { release(); }
    const rows = await poll(async () => (await db.query('SELECT * FROM public."Listing" WHERE "unitId"=$1', [unit.id])).rows, rows => rows.length === 1, 'One canonical draft created', 30000);
    const listing = rows[0]; assert.equal(listing.status, 'DRAFT'); assert.equal(listing.title, title); assert.equal(Number(listing.rent), 8900);
    await poll(async () => (await db.query('SELECT count(*)::int n FROM public."UnitMedia" WHERE "unitId"=$1', [unit.id])).rows[0].n, n => n === 1, 'Image linked once', 30000);
    await page.getByRole('link', { name: 'Fortsätt redigera och publicera', exact: true }).click();
    await page.getByRole('region', { name: 'Redigera annons', exact: true }).waitFor();
    const editor = page.getByRole('region', { name: 'Redigera annons', exact: true });
    assert.equal(await editor.getByRole('button', { name: 'Publicera annons', exact: true }).isDisabled(), true);
    await editor.getByLabel('Jag har granskat annonsen och vill publicera den. Jag godkänner bilden ovan som omslag.', { exact: true }).check();
    await editor.getByRole('button', { name: 'Publicera annons', exact: true }).click();
    await poll(async () => (await db.query('SELECT status FROM public."Listing" WHERE id=$1', [listing.id])).rows[0].status, value => value === 'PUBLISHED', 'Canonical publishing');
    await page.getByRole('link', { name: 'Öppna den publika annonsen', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Duplicera som utkast', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('kopiera') === listing.id);
    assert.equal(await page.getByLabel('Rubrik', { exact: true }).inputValue(), title);
    assert.equal(await page.getByLabel('Inflyttningsdatum', { exact: true }).inputValue(), '');
    assert.equal(await page.getByLabel('Sista ansökningsdag', { exact: true }).inputValue(), '');
    await page.getByRole('button', { name: 'Skapa annons (utkast)', exact: true }).click();
    const copies = await poll(async () => (await db.query('SELECT id,status,slug FROM public."Listing" WHERE "unitId"=$1', [unit.id])).rows, rows => rows.length === 2, 'Independent duplicate draft');
    assert.equal(copies.find(row => row.id !== listing.id).status, 'DRAFT');
    assert.equal(new Set(copies.map(row => row.slug)).size, 2);
    assert.equal((await db.query('SELECT count(*)::int n FROM public."UnitMedia" WHERE "unitId"=$1', [unit.id])).rows[0].n, 1);
    return { ux: ['018','019','020','024','025','027','029','034','141','143'], createdDraft: true, publicLink: true, duplicateDraft: true, mediaNotDuplicated: true };
  });

  await scenario('root-profile-field-errors-transport-guard-email-export', async () => {
    const { page, context } = await session('tenant');
    const original = (await db.query('SELECT "firstName","lastName",phone,address,email FROM public."Person" WHERE id=$1', [fixtures.accounts.tenant.personId])).rows[0];
    await visit(page, '/mina-sidor/profil');
    const form = page.locator('form').filter({ has: page.getByLabel('Förnamn', { exact: true }) });
    await page.getByLabel('Förnamn', { exact: true }).fill('');
    await page.getByLabel('Telefonnummer', { exact: true }).fill('0701112233');
    await page.getByLabel('Adress', { exact: true }).fill('Lokal provadress 7');
    await form.getByRole('button', { name: 'Spara uppgifter', exact: true }).click();
    await form.getByRole('alert').waitFor();
    assert.equal(await page.getByLabel('Telefonnummer', { exact: true }).inputValue(), '0701112233');
    assert.equal(await page.getByLabel('Förnamn', { exact: true }).getAttribute('aria-invalid'), 'true');
    assert.equal(await form.getByRole('alert').evaluate(el => el === document.activeElement), true);
    await page.locator('a[href="/mina-sidor"]:visible').first().click();
    const guard = page.getByRole('dialog', { name: 'Du har osparade ändringar', exact: true }); await guard.waitFor();
    assert.equal(await guard.getByRole('button', { name: 'Stanna kvar', exact: true }).evaluate(el => el === document.activeElement), true);
    await guard.getByRole('button', { name: 'Stanna kvar', exact: true }).click();
    await page.getByLabel('Förnamn', { exact: true }).fill(original.firstName);
    await page.route('**/mina-sidor/profil', route => route.request().method() === 'POST' ? route.abort('failed') : route.continue());
    await form.getByRole('button', { name: 'Spara uppgifter', exact: true }).click();
    await form.getByRole('alert').filter({ hasText: 'kunde inte bekräftas' }).waitFor();
    assert.equal(await page.getByLabel('Adress', { exact: true }).inputValue(), 'Lokal provadress 7');
    await page.unroute('**/mina-sidor/profil');
    const emailForm = page.locator('#byt-epost form');
    await page.getByLabel('Ny e-postadress', { exact: true }).fill('ogiltig-adress');
    await emailForm.getByRole('button', { name: 'Begär verifierat adressbyte', exact: true }).click();
    await emailForm.getByRole('alert').waitFor();
    assert.equal(await page.getByLabel('Ny e-postadress', { exact: true }).inputValue(), 'ogiltig-adress');
    assert.equal(await page.getByLabel('Ny e-postadress', { exact: true }).getAttribute('aria-invalid'), 'true');
    await page.getByLabel('Ny e-postadress', { exact:true }).fill('changed@example.invalid');
    assert.equal(await emailForm.getByRole('alert').count(),0);
    assert.equal(await page.getByLabel('Ny e-postadress', { exact:true }).getAttribute('aria-invalid'),null);
    assert.deepEqual((await db.query('SELECT "firstName","lastName",phone,address,email FROM public."Person" WHERE id=$1', [fixtures.accounts.tenant.personId])).rows[0], original);
    const exported = await context.request.get('/api/auth/gdpr-export?format=html');
    assert.equal(exported.status(), 200); assert.match(exported.headers()['content-type'], /text\/html/);
    assert.match(exported.headers()['content-disposition'], /attachment/); assert.match(exported.headers()['cache-control'], /no-store/);
    const html = await exported.text(); assert.match(html, /Dina uppgifter/); assert.ok(html.includes(original.firstName)); assert.ok(!/<script\b/i.test(html));
    return { ux: ['140','141','146','165','166','167'], fieldErrors: true, transportRetention: true, safeFocus: true, unchangedIdentity: true, readableExport: true };
  });

  await scenario('root-csv-file-mapping-preview-error-download', async () => {
    const { page } = await session('owner');
    await visit(page, '/admin/hyresgaster/import');
    const csv = '\ufeffFörnamn;Efternamn;Objekt;Start;Hyra\r\n=FORMEL;Testperson;SAKNAS-UIUX;2027-01-01;8500';
    // File.text strips UTF-8 BOM and a textarea normalizes CRLF to LF.
    const visibleCsv = csv.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
    await page.getByLabel('CSV-fil (högst 750 kB)', { exact: true }).setInputFiles({ name: 'lokal-import.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await poll(() => page.getByLabel('CSV-innehåll', { exact: true }).inputValue(), value => value === visibleCsv, 'CSV file retained');
    for (const [field, header] of Object.entries({ firstName: 'Förnamn', lastName: 'Efternamn', unitNumber: 'Objekt', contractStartDate: 'Start', rent: 'Hyra' })) await page.locator(`#map-${field}`).selectOption(header);
    await page.getByRole('button', { name: '2. Förhandsgranska', exact: true }).click();
    await page.getByRole('button', { name: 'Ladda ner felaktiga rader', exact: true }).waitFor();
    assert.equal(await page.getByLabel('CSV-innehåll', { exact: true }).inputValue(), visibleCsv);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Ladda ner felaktiga rader', exact: true }).click();
    const download = await downloadPromise; const destination = resolve(evidence, 'root-csv-error-report.csv'); await download.saveAs(destination);
    assert.ok(readFileSync(destination, 'utf8').includes("'=FORMEL"));
    await page.getByLabel('CSV-innehåll', { exact: true }).fill(csv.replace('8500', '8600'));
    await page.getByText('Innehållet har ändrats. Förhandsgranska igen innan du kör importen.', { exact: true }).waitFor();
    assert.equal(await page.locator('form').filter({ has: page.locator('input[name="previewProof"]') }).count(), 0);
    const manual = 'Förnamn;Efternamn;Objekt;Start;Hyra;Adresskolumn\nAnna;Test;123;2027-01-01;8000;test@example.invalid';
    await page.locator('#csv').fill(manual);
    assert.equal(await page.getByRole('button',{name:'2. Förhandsgranska',exact:true}).isDisabled(),true);
    await page.locator('#map-email').selectOption('Adresskolumn');
    await page.locator('#csv').fill(manual.replace('8000','8500'));
    assert.equal(await page.locator('#map-email').inputValue(),'Adresskolumn');
    assert.equal(await page.getByRole('button',{name:'2. Förhandsgranska',exact:true}).isEnabled(),true);
    return { ux: ['241','242','243','244'], mappedFile: true, serverPreview: true, escapedErrorDownload: true, staleProofBlocked: true };
  });

  await scenario('root-auth-password-visibility-validation-retention', async () => {
    const { context: authenticated, page: anchor } = await session('tenant');
    const context = await authenticated.browser().newContext({ baseURL: new URL(anchor.url()).origin, locale: 'sv-SE', viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      await visit(page, '/skapa-konto');
      await page.getByLabel('Förnamn', { exact: true }).fill('Lokalt UIUX-prov');
      await page.getByLabel('Efternamn', { exact: true }).fill('');
      await page.getByLabel('E-postadress', { exact: true }).fill('uiux@example.invalid');
      await page.locator('input[name="password"]').fill('lokalt-losenord-123');
      await page.locator('input[name="passwordConfirm"]').fill('annat-losenord-123');
      await page.getByText('Lösenorden stämmer inte överens ännu.', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Visa lösenord (minst 10 tecken)', exact: true }).click();
      assert.equal(await page.locator('input[name="password"]').getAttribute('type'), 'text');
      await page.getByRole('button', { name: 'Dölj lösenord (minst 10 tecken)', exact: true }).click();
      assert.equal(await page.locator('input[name="password"]').getAttribute('type'), 'password');
      await page.locator('input[name="passwordConfirm"]').fill('lokalt-losenord-123');
      await page.locator('button[type="submit"]').click(); await page.getByRole('alert').waitFor();
      await poll(() => page.getByLabel('Efternamn', { exact: true }).getAttribute('aria-invalid'), value => value === 'true', 'Returned server validation');
      assert.equal(await page.getByLabel('Förnamn', { exact: true }).inputValue(), 'Lokalt UIUX-prov');
      assert.equal(await page.locator('input[name="password"]').inputValue(), 'lokalt-losenord-123');
      assert.equal(await page.getByLabel('Efternamn', { exact: true }).getAttribute('aria-invalid'), 'true');
      assert.equal(await page.getByLabel('Efternamn', { exact: true }).evaluate(el => el === document.activeElement), true);
      return { ux: ['139','140','141','148','176','213','214','215'], passwordVisibility: true, liveMatch: true, invalidSubmissionRetained: true, fieldFocus: true };
    } finally { await context.close(); }
  });

  await scenario('root-application-conditional-fields-expired-session', async () => {
    const unit = await freshUnit(tag()); const slug = tag();
    const listing = (await db.query(`INSERT INTO public."Listing" ("organizationId","unitId",title,slug,description,category,status,rent) VALUES ($1,$2,$3,$3,'En lokal testannons för sessionsåterhämtning.','RENTAL','PUBLISHED',8500) RETURNING id`, [fixtures.organizationId, unit.id, slug])).rows[0];
    const { page, context } = await session('applicant');
    await visit(page, `/annons/${slug}/ansok`);
    await page.getByLabel('Boendeform', { exact: true }).selectOption('hyresratt');
    await page.getByLabel('Nuvarande hyresvärd', { exact: true }).fill('Lokal tidigare värd');
    await page.locator('select[name="employment"]').selectOption('anstalld');
    await page.getByLabel('Arbetsgivare', { exact: true }).fill('Lokalt testföretag');
    await page.locator('select[name="employment"]').selectOption('student');
    assert.equal(await page.getByLabel('Arbetsgivare', { exact: true }).count(), 0);
    await page.locator('select[name="employment"]').selectOption('anstalld');
    assert.equal(await page.getByLabel('Arbetsgivare', { exact: true }).inputValue(), 'Lokalt testföretag');
    await page.locator('input[name="monthlyIncome"]').fill('24000');
    await context.clearCookies();
    await page.getByRole('button', { name: 'Skicka ansökan', exact: true }).click();
    await page.getByRole('link', { name: 'Logga in i en ny flik', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, `/annons/${slug}/ansok`);
    assert.equal(await page.getByLabel('Arbetsgivare', { exact: true }).inputValue(), 'Lokalt testföretag');
    assert.equal(await page.locator('input[name="monthlyIncome"]').inputValue(), '24000');
    assert.equal(await page.getByRole('link', { name: 'Logga in i en ny flik', exact: true }).getAttribute('target'), '_blank');
    assert.equal((await db.query('SELECT count(*)::int n FROM public."Application" WHERE "listingId"=$1', [listing.id])).rows[0].n, 0);
    return { ux: ['121','122','141','146','222'], conditionalFieldsRetained: true, expiredSessionRecovery: true, noApplicationCreated: true };
  });

  await scenario('root-public-already-applied-share-gallery-unavailable', async () => {
    const { page, context } = await session('applicant');
    const unit = await freshUnit(tag()), slug = tag();
    await db.query(`UPDATE public."Unit" SET status='PUBLISHED' WHERE id=$1`, [unit.id]);
    const active = (await db.query(`INSERT INTO public."Listing" ("organizationId","unitId",title,slug,description,category,status,rent) VALUES ($1,$2,$3,$3,'En lokal publik testannons med egen aktiv ansökan.','RENTAL','PUBLISHED',8500) RETURNING id,slug`, [fixtures.organizationId, unit.id, slug])).rows[0];
    const application = (await db.query(`INSERT INTO public."Application" ("organizationId","listingId",status) VALUES ($1,$2,'SUBMITTED') RETURNING id`, [fixtures.organizationId, active.id])).rows[0];
    await db.query(`INSERT INTO public."ApplicationMember" ("applicationId","personId",role) VALUES ($1,$2,'MAIN_APPLICANT')`, [application.id, fixtures.accounts.applicant.personId]);
    await visit(page, `/annons/${active.slug}`);
    await page.getByText('Du har redan en aktiv ansökan till detta objekt.', { exact: false }).waitFor();
    await page.getByRole('link', { name: 'Följ din ansökan', exact: true }).first().waitFor();
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Dela annons', exact: true }).click();
    await page.getByText('Länken är kopierad.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), new URL(`/annons/${active.slug}`, page.url()).href);
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, `/annons/${fixtures.catalogSlug}`);
    const imageButtons = page.getByRole('button', { name: /^Förstora / }); assert.ok(await imageButtons.count());
    await imageButtons.first().click(); const gallery = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Stäng', exact: true }) }); await gallery.waitFor();
    assert.match(await gallery.innerText(), /Bild 1 av \d+/);
    const touch = await context.newCDPSession(page);
    try {
      await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const swipe = async direction => {
        await gallery.locator('img').evaluate(element => element.decode());
        const box = await gallery.locator('img').boundingBox(); assert.ok(box && box.width > 100);
        const y = box.y + box.height / 2;
        const fractions = direction === 'next' ? [0.8, 0.65, 0.5, 0.35, 0.2] : [0.2, 0.35, 0.5, 0.65, 0.8];
        for (const [index, fraction] of fractions.entries()) await touch.send('Input.dispatchTouchEvent', { type: index === 0 ? 'touchStart' : 'touchMove', touchPoints: [{ x: box.x + box.width * fraction, y, id: 1 }] });
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      assert.equal(await gallery.locator('img').evaluate(element => getComputedStyle(element).touchAction), 'pan-y pinch-zoom');
      await swipe('next'); await gallery.getByRole('status').filter({ hasText: 'Bild 2 av' }).waitFor();
      await swipe('previous'); await gallery.getByRole('status').filter({ hasText: 'Bild 1 av' }).waitFor();
    } finally { await touch.detach(); }
    await page.keyboard.press('Escape'); assert.equal(await gallery.isVisible(), false);
    assert.equal(await imageButtons.first().evaluate(el => el === document.activeElement), true);
    const missing = await page.goto(`/annons/${tag()}`); assert.ok([200, 404].includes(missing.status()));
    await page.getByRole('heading', { name: /inte.*tillgänglig|inte.*sökbar|hittades inte/i }).waitFor();
    return { ux: ['117','265','266','267','271','272','273'], alreadyApplied: true, shareCopied: true, nativeMobileSwipeBothDirections: true, verticalPanAndPinchAllowed: true, galleryKeyboardAndFocus: true, unavailableCopy: true };
  });
  await scenario('root-query-filter-soft-navigation-scroll-and-history', async () => {
    const name = tag();
    for (let i = 1; i <= 4; i++) await db.query('INSERT INTO public."Property" ("organizationId",name,address,city) VALUES ($1,$2,$3,$4)', [fixtures.organizationId, `${name} ${i}`, `Lokal filtergata ${i}`, 'Teststad']);
    const { page } = await session('owner'); await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, '/admin/fastigheter?sidstorlek=10');
    const query = page.getByLabel('Sök fastighetsnamn', { exact: true });
    const form = page.locator('form').filter({ has: query });
    await query.fill(name);
    const token = tag(); await page.evaluate(value => { window.__uiuxDocumentIdentity = value; window.scrollTo(0, 80); }, token);
    const before = await page.evaluate(() => scrollY);
    let documentNavigations = 0;
    const watch = request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame() && request.resourceType() === 'document') documentNavigations++; };
    page.on('request', watch);
    try {
      await form.getByRole('button', { name: 'Sök', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('q') === name);
      await poll(() => page.locator('main').innerText(), value => value.includes(`${name} 4`), 'Filtered rows rendered');
      assert.equal(await page.evaluate(() => window.__uiuxDocumentIdentity), token);
      assert.equal(documentNavigations, 0, 'Filtering reuses the document');
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - before) <= 2, 'Filtering keeps the visible scroll position');
      await page.goBack(); await page.waitForURL(url => !url.searchParams.has('q'));
      assert.equal(await page.evaluate(() => window.__uiuxDocumentIdentity), token);
      assert.equal(documentNavigations, 0);
      return { ux: ['137', '156', '157'], queryInUrl: true, rows: 4, newDocuments: documentNavigations, scrollRetained: true, historyBack: true };
    } finally { page.off('request', watch); }
  });

}
