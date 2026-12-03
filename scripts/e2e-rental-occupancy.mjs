import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

/** Real database → dashboard/report → drill-through/CSV, in disposable CI only. */
export async function verifyRentalOccupancyBrowser({ app, admin, createAccount, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1", "Occupancy fixtures require an isolated local application");
  const account = await createAccount("OccupancyBrowser", true);
  const actor = await admin.from("User").select("id,organizationId").eq("email", account.email).single();
  assert.equal(actor.error, null);
  assert.ok(actor.data?.organizationId);
  const org = actor.data.organizationId;
  const prefix = `fad220-${randomUUID()}`;
  const q = value => "'" + String(value).replaceAll("'", "''") + "'";
  const day = runFixtureSql("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date");
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
  runFixtureSql(`
    BEGIN;
    INSERT INTO public."Property"(id,"organizationId",name,address,city)
      VALUES(${q(prefix)},${q(org)},${q(prefix)},'Synthetic occupancy street','Teststad');
    INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
      SELECT ${q(prefix)}||'-'||name,${q(org)},${q(prefix)},name,type::public."UnitType",status::public."UnitStatus",'Synthetic occupancy street','Teststad',7500
      FROM (VALUES('ongoing','APARTMENT','UPCOMING'),('renovating','APARTMENT','RENOVATING'),
        ('future','APARTMENT','RENTED'),('available','PARKING','PUBLISHED'),('archived','APARTMENT','ARCHIVED')) fixture(name,type,status);
    INSERT INTO public."Person"(id,"organizationId","firstName","lastName")
      VALUES(${q(prefix + '-person')},${q(org)},'PRIVATE-OCCUPANCY-TENANT','Synthetic'),
        (${q(prefix + '-co-person')},${q(org)},'PRIVATE-OCCUPANCY-COTENANT','Synthetic'),
        (${q(prefix + '-next-person')},${q(org)},'PRIVATE-OCCUPANCY-FUTURE','Synthetic');
    INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent)
      SELECT ${q(prefix)}||'-contract-'||name,${q(org)},${q(prefix)}||'-'||name,${q(prefix)}||'-contract-'||name,'ACTIVE',
        CASE WHEN name='future' THEN ${q(day)}::date+1 ELSE ${q(day)}::date-30 END,7500
      FROM (VALUES('ongoing'),('renovating'),('future'),('archived')) fixture(name);
    UPDATE public."Contract" SET "endDate"=${q(day)}::date+1 WHERE id=${q(prefix + '-contract-ongoing')};
    INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent)
      VALUES(${q(prefix + '-contract-next')},${q(org)},${q(prefix + '-ongoing')},${q(prefix + '-contract-next')},'ACTIVE',${q(day)}::date+2,7500);
    INSERT INTO public."ContractParty"("contractId","personId",role)
      VALUES(${q(prefix + '-contract-ongoing')},${q(prefix + '-person')},'TENANT'),
        (${q(prefix + '-contract-ongoing')},${q(prefix + '-co-person')},'CO_TENANT'),
        (${q(prefix + '-contract-next')},${q(prefix + '-next-person')},'TENANT');
    COMMIT;
  `);
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ baseURL: origin.origin, viewport: { width: 390, height: 844 }, locale: "sv-SE", timezoneId: "Europe/Stockholm" });
  await context.addCookies([...account.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: origin.origin })));
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  const query = new URLSearchParams({ fastighet: prefix, fran: "2020-01-01", till: "2020-01-02" });
  async function visit(path) {
    const response = await page.goto(path, { waitUntil: "networkidle", timeout: 45000 });
    assert.equal(response?.status(), 200);
    await page.locator("main").getByRole("heading", { level: 1 }).first().waitFor();
  }
  async function csvFromPage(name) {
    const href = await page.getByRole("link", { name, exact: true }).getAttribute("href");
    const response = await context.request.get(new URL(href, app).href);
    assert.equal(response.status(), 200);
    return response.text();
  }
  async function assertProjection(expectedOccupied, expectedRate) {
    const summary = await admin.rpc("rental_occupancy_summary", { p_organization_id: org, p_actor_user_id: actor.data.id, p_property_id: prefix, p_unit_type: null, p_now: new Date().toISOString() });
    assert.equal(summary.error, null);
    assert.equal(summary.data.referenceDay, day);
    assert.equal(summary.data.eligible, 4);
    assert.equal(summary.data.occupied, expectedOccupied);
    assert.equal(summary.data.available, 1);
    await visit(`/admin?fastighet=${encodeURIComponent(prefix)}`);
    const panel = page.getByRole("region", { name: "Aktuell avtalsbeläggning", exact: true });
    await panel.getByRole("link", { name: `Visa underlag: Avtalsbeläggning, ${expectedRate} %`, exact: true }).waitFor();
    await panel.getByRole("link", { name: `Visa underlag: Objekt med aktuellt avtal, ${expectedOccupied}`, exact: true }).waitFor();
    assert.ok((await panel.innerText()).includes(day));
    assert.ok((await panel.innerText()).includes(prefix));
    await panel.getByText("Definition och avgränsning", { exact: true }).click();
    assert.ok((await panel.innerText()).includes("Varje objekt räknas en gång"));
    await panel.getByRole("link", { name: `Visa underlag: Avtalsbeläggning, ${expectedRate} %`, exact: true }).click();
    await page.getByRole("heading", { name: "Underlag: Avtalsbeläggning", exact: true }).waitFor();
    const detailUrl = new URL(page.url());
    assert.equal(detailUrl.searchParams.get("fastighet"), prefix);
    assert.equal(detailUrl.searchParams.get("status"), "OCCUPIED");
    assert.equal(detailUrl.searchParams.get("period"), "snapshot");
    assert.match(await page.locator("main").innerText(), new RegExp(`${expectedOccupied} poster`));
    const detailCsv = await csvFromPage("Exportera hela underlaget CSV");
    assert.ok(detailCsv.includes("Avtalsbeläggning;renovating;Aktuellt aktivt avtal;" + day));
    assert.equal(detailCsv.includes("Avtalsbeläggning;ongoing;Aktuellt aktivt avtal;" + day), expectedOccupied === 2);
    assert.ok(!detailCsv.includes("Avtalsbeläggning;future;"));
    assert.ok(!detailCsv.includes("Avtalsbeläggning;archived;"));
    assert.ok(!detailCsv.includes("PRIVATE-OCCUPANCY"));
    assert.ok(detailCsv.includes("Varje objekt räknas en gång"));
    await visit(`/admin/rapporter?${query}`);
    await page.getByRole("link", { name: `Visa underlag: Aktuell avtalsbeläggning, ${expectedRate} %`, exact: true }).waitFor();
    await page.getByRole("link", { name: "Visa underlag: Hyresbeståndets objekt, 4", exact: true }).waitFor();
    await page.getByRole("link", { name: "Visa underlag: Totalt antal objekt, 5", exact: true }).waitFor();
    await page.getByRole("link", { name: "Visa underlag: Andel med status Uthyrd, 20 %", exact: true }).waitFor();
    const summaryCsv = await csvFromPage("Exportera rapportöversikt CSV");
    assert.ok(summaryCsv.includes(`Aktuell avtalsbeläggning;Aktuell avtalsbeläggning;${expectedRate};%`));
    assert.ok(summaryCsv.includes("Andel med status Uthyrd;20;%"));
    assert.ok(summaryCsv.includes(day + ";" + prefix + ";Alla objektstyper;"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  try {
    await assertProjection(2, 50);
    await visit(`/admin/objekt?fastighet=${encodeURIComponent(prefix)}`);
    // On mobile the responsive label is part of the accessible cell name.
    const ongoingCell = page.locator('td[data-label="Objektsnr"]').filter({ hasText: /^ongoing$/ });
    const ongoingRow = page.getByRole("row").filter({ has: ongoingCell });
    const ongoingText = await ongoingRow.innerText();
    assert.match(ongoingText, /PRIVATE-OCCUPANCY-TENANT/);
    assert.match(ongoingText, /PRIVATE-OCCUPANCY-COTENANT/);
    assert.doesNotMatch(ongoingText, /PRIVATE-OCCUPANCY-FUTURE/);
    await ongoingRow.getByRole("link", { name: "Öppna objekt", exact: true }).click();
    await page.getByRole("heading", { name: "Gällande avtal", exact: true }).waitFor();
    await page.getByText(prefix + "-contract-ongoing", { exact: true }).waitFor();
    assert.equal(await page.getByText(prefix + "-contract-next", { exact: true }).count(), 0);
    runFixtureSql(`INSERT INTO public."Termination"(id,"organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
      VALUES(${q(prefix + '-notice')},${q(org)},${q(prefix + '-contract-ongoing')},${q(prefix + '-person')},${q(day)}::date-1,${q(day)}::date-1,${q(day)}::date-1,'REQUESTED');`);
    await assertProjection(2, 50);
    runFixtureSql(`UPDATE public."Termination" SET status='CONFIRMED',"effectiveEndDate"=${q(day)}::date WHERE id=${q(prefix + '-notice')};`);
    await assertProjection(2, 50);
    await visit(`/admin/rapporter?${query}&typ=APARTMENT`);
    await page.getByRole("link", { name: "Visa underlag: Aktuell avtalsbeläggning, 66,7 %", exact: true }).waitFor();
    const categoryCsv = await csvFromPage("Exportera rapportöversikt CSV");
    assert.ok(categoryCsv.includes("Aktuell avtalsbeläggning;Aktuell avtalsbeläggning;66.7;%"));
    assert.ok(categoryCsv.includes(day + ";" + prefix + ";Hyreslägenhet;"));
    runFixtureSql(`UPDATE public."Termination" SET "effectiveEndDate"=${q(day)}::date-1 WHERE id=${q(prefix + '-notice')};`);
    await assertProjection(1, 25);
    assert.deepEqual(pageErrors, []);
    console.log("FAD220 browser E2E passed: shared current occupancy, requested/confirmed/final/past end, co-tenant deduplication, renovating/archived/future units, property/category filters, mobile dashboard/report/detail/CSV agreement");
  } finally {
    await context.close();
    await browser.close();
  }
  // The caller destroys the local Supabase stack, including these synthetic rows.
}
