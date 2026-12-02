import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

export async function verifyMoveOutBrowser({ app, admin, createAccount, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const staff = await createAccount("MoveOutOperator", true);
  const resident = await createAccount("MoveOutResident");
  const other = await createAccount("MoveOutNonParty");
  const { data: person, error } = await admin.from("Person").select("id,organizationId").eq("email", resident.email).single();
  assert.equal(error, null);
  const id = "fv-move-" + randomUUID();
  const quote = value => "'" + value.replaceAll("'", "''") + "'";
  const organization = quote(person.organizationId);
  const property = quote(id + "-property"), unit = quote(id + "-unit"), contract = quote(id);
  const termination = quote(id + "-termination"), moveOut = quote(id + "-case");

  runFixtureSql(`
    INSERT INTO public."Property" (id,"organizationId",name,address,city)
      VALUES (${property},${organization},'Synthetic move-out fixture','Testgatan 1','Teststad');
    INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
      VALUES (${unit},${organization},${property},${unit},'APARTMENT','RENTED','Testgatan 1','Teststad',5000);
    INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate","endDate",rent)
      VALUES (${contract},${organization},${unit},${contract},'ACTIVE',CURRENT_DATE-30,CURRENT_DATE-1,5000);
    INSERT INTO public."ContractParty" ("contractId","personId",role)
      VALUES (${contract},${quote(person.id)},'TENANT');
    INSERT INTO public."Termination" (id,"organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
      VALUES (${termination},${organization},${contract},${quote(person.id)},CURRENT_DATE-1,CURRENT_DATE-1,CURRENT_DATE-1,'CONFIRMED');
    INSERT INTO public."MoveOutCase" (id,"organizationId","contractId","terminationId","unitId")
      VALUES (${moveOut},${organization},${contract},${termination},${unit});
  `);

  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  async function session(account) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "sv-SE", timezoneId: "Europe/Stockholm" });
    await context.addCookies([...account.cookies].map(([name,value]) => ({ name, value: encodeURIComponent(value), url: origin.origin })));
    return context.newPage();
  }
  async function expand(locator, label) {
    const summary = locator.getByText(label, { exact: true });
    if (!await summary.evaluate(node => node.parentElement.open)) await summary.click();
  }
  const dateTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" });
  const observedTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "full", timeStyle: "short" });
  const first = new Date(Date.now() + 2 * 86_400_000);
  const later = new Date(Date.now() + 3 * 86_400_000);

  try {
    const [adminPage, residentPage, otherPage] = await Promise.all([session(staff), session(resident), session(other)]);
    assert.equal((await adminPage.goto(app + "/admin/uppsagningar", { waitUntil: "networkidle" })).status(), 200);
    const row = adminPage.getByRole("row").filter({ hasText: id });
    await row.getByText("Avflyttningsbesiktningar", { exact: true }).waitFor();
    await expand(row, "Avflyttningsbesiktningar");
    const final = row.getByRole("listitem").filter({ has: adminPage.getByText("Slutbesiktning", { exact: true }) });
    await final.getByLabel("Datum och tid (svensk tid)").fill(dateTime.format(first).replace(" ", "T"));
    await final.getByRole("button", { name: "Boka besiktning", exact: true }).click();
    await final.getByText(observedTime.format(first), { exact: true }).waitFor();

    const portalUrl = app + "/mina-sidor/avtal/" + id;
    assert.equal((await residentPage.goto(portalUrl, { waitUntil: "networkidle" })).status(), 200);
    await residentPage.getByText(observedTime.format(first), { exact: true }).waitFor();
    await otherPage.goto(portalUrl, { waitUntil: "networkidle" });
    assert.equal(await otherPage.getByText(observedTime.format(first), { exact: true }).count(), 0);

    const stalePage = await session(staff);
    await stalePage.goto(app + "/admin/uppsagningar", { waitUntil: "networkidle" });
    const staleRow = stalePage.getByRole("row").filter({ hasText: id });
    await expand(staleRow, "Avflyttningsbesiktningar");
    const staleFinal = staleRow.getByRole("listitem").filter({ has: stalePage.getByText("Slutbesiktning", { exact: true }) });

    const reschedule = final.getByRole("button", { name: "Boka om besiktning", exact: true });
    await final.getByLabel("Datum och tid (svensk tid)").fill(dateTime.format(later).replace(" ", "T"));
    let loseResponse = true;
    let lost = false;
    const handleResponse = async route => {
      if (route.request().method() !== "POST" || !route.request().headers()["next-action"] || !loseResponse) return route.continue();
      loseResponse = false;
      const upstream = await route.fetch();
      assert.equal(upstream.status(), 200);
      assert.equal(runFixtureSql(`SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=${termination}
        AND action='move_out_inspection_scheduled' AND "after"->>'action'='reschedule'`), "1");
      lost = true;
      await route.abort();
    };
    await adminPage.route(app + "/admin/uppsagningar", handleResponse);
    await reschedule.click();
    await final.getByRole("alert").filter({ hasText: "Åtgärden kunde inte bekräftas" }).waitFor();
    assert.equal(lost, true);
    await adminPage.unroute(app + "/admin/uppsagningar", handleResponse);
    await reschedule.click();
    await final.getByText(observedTime.format(later), { exact: true }).waitFor();
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=${termination}
      AND action='move_out_inspection_scheduled' AND "after"->>'action'='reschedule'`), "1");

    await staleFinal.getByLabel("Bekräfta avbokning").check();
    await staleFinal.getByRole("button", { name: "Avboka besiktning", exact: true }).click();
    await staleFinal.getByRole("alert").filter({ hasText: "har ändrats" }).waitFor();

    await residentPage.reload({ waitUntil: "networkidle" });
    await residentPage.getByText(observedTime.format(later), { exact: true }).waitFor();

    await final.getByLabel("Bekräfta avbokning").check();
    await final.getByRole("button", { name: "Avboka besiktning", exact: true }).click();
    await final.getByText("Ingen tid bokad", { exact: true }).waitFor();
    await residentPage.reload({ waitUntil: "networkidle" });
    await residentPage.getByText("Ingen tid bokad", { exact: true }).waitFor();
    await expand(residentPage, "Bokningshistorik");
    const history = residentPage.getByRole("listitem").filter({ hasText: /^Avbokad / });
    await history.waitFor();
    assert.match(await history.innerText(), /Tid som togs bort/);

    await expand(row, "Avflyttningens checklista");
    assert.equal(await row.getByRole("button", { name: "Slutför avflyttning", exact: true }).count(), 0);
    const keys = row.getByRole("listitem").filter({ hasText: "Nycklarna är återlämnade" });
    await keys.getByLabel("Underlagsreferens (valfri)").fill("KEY-FIXTURE");
    await keys.getByRole("button", { name: "Registrera utfört moment" }).click();
    await keys.getByText("Underlag KEY-FIXTURE", { exact: true }).waitFor();
    await adminPage.reload({ waitUntil: "networkidle" });
    await expand(row, "Avflyttningens checklista");
    await keys.getByText("Underlag KEY-FIXTURE", { exact: true }).waitFor();
    for (const label of ["Avflyttningsbesiktningen är genomförd", "Mätarställningen är dokumenterad", "Slutavräkningen har granskats"]) {
      const step = row.getByRole("listitem").filter({ hasText: label });
      await step.getByRole("button", { name: "Registrera utfört moment" }).click();
      await step.getByRole("button", { name: "Uppdatera moment" }).waitFor();
    }
    await row.getByRole("button", { name: "Slutför avflyttning", exact: true }).click();
    await row.getByText("Avflyttningen är slutförd. Granska objektets tillgänglighet och befintliga annonser inför nästa uthyrning.").waitFor();
    assert.equal(runFixtureSql(`SELECT status FROM public."Contract" WHERE id=${contract}`), "ENDED");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."MoveOutStep" WHERE "moveOutId"=${moveOut}`), "4");
    console.log("FV-GR-018/019 move-out browser E2E passed");
  } finally {
    await browser.close();
  }
}
