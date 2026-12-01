import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

/** Ordinary staff workflow against the disposable loopback CI database. */
export async function verifyInternalTransferBrowser({ app, admin, createAccount, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1", "Transfer fixtures require a local disposable environment");
  const account = await createAccount("TransferStaff", true);
  const resident = await createAccount("TransferResident");
  const actor = await admin.from("User").select("id,organizationId").eq("email", account.email).single();
  const person = await admin.from("Person").select("id,organizationId").eq("email", resident.email).single();
  assert.equal(actor.error, null);
  assert.equal(person.error, null);
  assert.equal(actor.data.organizationId, person.data.organizationId);
  const org = actor.data.organizationId;
  const prefix = `fad196-browser-${randomUUID()}`;
  const q = value => "'" + String(value).replaceAll("'", "''") + "'";
  const oldId = `${prefix}-old`, newId = `${prefix}-new`;
  const oldNumber = `${prefix}-OLD`, newNumber = `${prefix}-NEW`;
  const endDate = runFixtureSql("SELECT (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm') + interval '1 month' - interval '1 day')::date");
  runFixtureSql(`
    INSERT INTO public."Property" (id,"organizationId",name,address,city)
    VALUES (${q(prefix)},${q(org)},'Synthetic internal transfer','Testgatan','Teststad');
    INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city)
    VALUES (${q(oldId)},${q(org)},${q(prefix)},'OLD','APARTMENT','RENTED','Testgatan 1','Teststad'),
      (${q(newId)},${q(org)},${q(prefix)},'NEW','APARTMENT','RENTED','Testgatan 2','Teststad');
    INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",type,status,"startDate","noticePeriodMonths",rent)
    VALUES (${q(oldId)},${q(org)},${q(oldId)},${q(oldNumber)},'RESIDENTIAL','ACTIVE',
        (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date-365,0,8500),
      (${q(newId)},${q(org)},${q(newId)},${q(newNumber)},'RESIDENTIAL','ACTIVE',
        (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date,0,9000);
    INSERT INTO public."ContractParty" ("contractId","personId",role)
    VALUES (${q(oldId)},${q(person.data.id)},'TENANT'),(${q(newId)},${q(person.data.id)},'TENANT');
    INSERT INTO public."Listing" (id,"organizationId","unitId",title,description,slug,category,status,rent)
    VALUES (${q(prefix)},${q(org)},${q(newId)},'Synthetic transfer listing','Synthetic browser acceptance fixture',${q(prefix)},'RENTAL','COMPLETED',9000);
    INSERT INTO public."Application" (id,"organizationId","listingId","mainApplicantPersonId",status,"isInternalTransfer")
    VALUES (${q(prefix)},${q(org)},${q(prefix)},${q(person.data.id)},'CONTRACT_SIGNED',true);
    INSERT INTO public."ApplicationMember" ("applicationId","personId",role)
    VALUES (${q(prefix)},${q(person.data.id)},'MAIN_APPLICANT');
    INSERT INTO public."Offer" (id,"organizationId","listingId","applicationId","personId",status,"expiresAt","isInternalTransfer","contractId")
    VALUES (${q(prefix)},${q(org)},${q(prefix)},${q(prefix)},${q(person.data.id)},'ACCEPTED',CURRENT_TIMESTAMP+interval '1 day',true,${q(newId)});
  `);
  const caseId = runFixtureSql(`SELECT id FROM public."InternalTransferCase" WHERE "offerId"=${q(prefix)}`);
  assert.ok(caseId);
  const oldSnapshot = () => runFixtureSql(`SELECT jsonb_build_object('status',status,'endDate',"endDate",'effectiveEndDate',"terminationEffectiveDate",'version',version) FROM public."Contract" WHERE id=${q(oldId)}`);
  const before = oldSnapshot();
  const noNotice = () => assert.equal(runFixtureSql(`SELECT count(*) FROM public."Termination" WHERE "contractId"=${q(oldId)}`), "0");
  noNotice();
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "sv-SE", timezoneId: "Europe/Stockholm" });
  await context.addCookies([...account.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: origin.origin })));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto(app + "/admin/omflyttningar");
    const card = page.getByRole("article", { name: `Omflyttning till ${newNumber}`, exact: true });
    await card.getByRole("button", { name: "Ta ansvar för ärendet", exact: true }).click();
    await card.getByLabel("Gammalt avtal som ska avslutas", { exact: true }).waitFor();
    assert.equal(oldSnapshot(), before, "Claiming a case leaves the old lease unchanged");
    noNotice();
    await card.getByLabel("Gammalt avtal som ska avslutas", { exact: true }).selectOption(oldId);
    await card.getByLabel("Godkänt slutdatum för det gamla avtalet", { exact: true }).fill(endDate);
    await card.getByRole("checkbox", { name: "Jag har stämt av avtal och datum med hyresgästen. Planen sparas inför separat bekräftelse.", exact: true }).check();
    await card.getByRole("button", { name: "Spara samordningsplan", exact: true }).click();
    await card.getByRole("button", { name: "Bekräfta samordning", exact: true }).waitFor();
    assert.equal(oldSnapshot(), before, "Saving the explicit plan leaves the old lease unchanged");
    noNotice();
    const planned = JSON.parse(runFixtureSql(`SELECT jsonb_build_object('status',status,'oldContractId',"oldContractId",'date',"approvedEndDate"::date,'handler',"responsibleUserId") FROM public."InternalTransferCase" WHERE id=${q(caseId)}`));
    assert.deepEqual(planned, { status: "PENDING", oldContractId: oldId, date: endDate, handler: actor.data.id });
    await card.getByRole("checkbox", { name: "Jag bekräftar samordningen enligt den sparade planen.", exact: true }).check();
    await card.getByRole("button", { name: "Bekräfta samordning", exact: true }).click();
    await card.getByText("Samordning bekräftad", { exact: true }).waitFor();
    const confirmed = JSON.parse(runFixtureSql(`SELECT jsonb_build_object('status',x.status,'oldStatus',o.status,'newStatus',n.status,
      'oldContractId',n."replacesContractId",'terminationStatus',t.status,'date',t."effectiveEndDate"::date,
      'noticeCount',(SELECT count(*) FROM public."Termination" WHERE "contractId"=${q(oldId)}),
      'moveCount',(SELECT count(*) FROM public."MoveOutCase" WHERE "contractId"=${q(oldId)}),
      'auditCount',(SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=${q(caseId)} AND action='internal_transfer_confirmed'))
      FROM public."InternalTransferCase" x JOIN public."Contract" o ON o.id=x."oldContractId"
      JOIN public."Contract" n ON n.id=x."newContractId" JOIN public."Termination" t ON t.id=x."terminationId" WHERE x.id=${q(caseId)}`));
    assert.deepEqual(confirmed, { status: "CONFIRMED", oldStatus: "ACTIVE", newStatus: "ACTIVE", oldContractId: oldId,
      terminationStatus: "CONFIRMED", date: endDate, noticeCount: 1, moveCount: 1, auditCount: 1 });
    for (const width of [390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await card.getByText("Samordning bekräftad", { exact: true }).waitFor();
      await card.getByText("Bekräftat slutdatum", { exact: true }).waitFor();
      assert.equal(await card.getByRole("button", { name: "Bekräfta samordning", exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true,
        `Transfer receipt fits viewport ${width}`);
    }
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=${q(caseId)} AND action='internal_transfer_confirmed'`), "1");
    assert.deepEqual(errors, []);
    console.log("FAD196 browser E2E passed: claim, explicit saved plan, separate confirmation, unchanged old lease until confirmation, one notice/move-out/audit and durable mobile/tablet/desktop receipt");
  } finally {
    await context.close();
    await browser.close();
  }
  // The caller destroys the disposable database, including every synthetic row.
}
