import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

/** Real UI import recovery, only inside the caller's disposable loopback stack. */
export async function verifyImportBrowser({ app, admin, createAccount, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const account = await createAccount("ImportBrowser", true);
  const actor = await admin.from("User").select("id,organizationId").eq("email", account.email).single();
  assert.ok(!actor.error && actor.data?.organizationId);
  const org = actor.data.organizationId;
  const prefix = `fad154-browser-${randomUUID()}`;
  const q = value => "'" + value.replaceAll("'", "''") + "'";
  runFixtureSql(`INSERT INTO public."Property" (id,"organizationId",name,address,city)
    VALUES (${q(prefix)},${q(org)},'Synthetic import browser','Testgatan','Teststad');
    INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT ${q(prefix)} || '-' || i,${q(org)},${q(prefix)},${q(prefix)} || '-' || i,'APARTMENT','Testgatan','Teststad' FROM generate_series(1,500) i;`);
  const header = "firstName;lastName;unitNumber;contractNumber;contractStartDate;rent;email";
  const csv = [header, ...Array.from({ length: 500 }, (_, index) =>
    `Synthetic;Import;${prefix}-${index + 1};${prefix}-${index + 1};2026-11-30;8500;${prefix}-${index}@example.invalid`)].join("\n");
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addCookies([...account.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: origin.origin })));
  const page = await context.newPage();
  const importPage = /\/admin\/hyresgaster\/import(?:\?.*)?$/;
  let failureMode = "none";
  let stage = "initial navigation";
  let actionPosts = 0;
  let faultInjected = false;
  let documentNumber = 0;
  const unexpectedErrors = [];
  const scriptFailures = [];
  page.on("framenavigated", frame => { if (frame === page.mainFrame()) documentNumber += 1; });
  page.on("pageerror", error => {
    if (failureMode === "none" || /hydration|Minified React error #418/i.test(error.message)) {
      unexpectedErrors.push(`${new Date().toISOString()} ${stage} document ${documentNumber} (${new URL(page.url()).pathname}): ${error.stack ?? error.message}`);
    }
  });
  page.on("response", response => {
    if (response.request().resourceType() === "script" && response.status() >= 400) {
      scriptFailures.push({ path: new URL(response.url()).pathname, status: response.status() });
    }
  });
  page.on("requestfailed", request => {
    if (request.resourceType() === "script") {
      scriptFailures.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText });
    }
  });
  async function interruptImport(route) {
    if (route.request().method() !== "POST" || failureMode === "none") return route.continue();
    actionPosts += 1;
    // Target the second durable batch, not a transport request's ordinal.
    // Next may replay or preflight an action; only intercept once the first
    // fifty source rows have been committed for this exact synthetic fixture.
    if (faultInjected) return route.continue();
    const checkpoint = await admin.from("ImportJob").select("id,rowResults,sourceRows")
      .eq("organizationId", org).eq("importType", "tenants").eq("status", "RUNNING");
    assert.equal(checkpoint.error, null);
    const matching = (checkpoint.data ?? []).find(job =>
      Array.isArray(job.sourceRows) && JSON.stringify(job.sourceRows[0] ?? {}).includes(prefix));
    if (matching?.rowResults?.length !== 50) return route.continue();
    if (failureMode === "lose-committed-response") {
      const result = await route.fetch();
      assert.equal(result.status(), 200, "The second batch reaches the server before its response is lost");
      await result.dispose();
    }
    faultInjected = true;
    await route.abort("connectionreset");
  }

  const progress = () => page.getByRole("progressbar", { name: "Behandlade importrader" });
  async function assertProgress(value) {
    try {
      await page.waitForFunction(expected => document.querySelector('progress[aria-label="Behandlade importrader"]')?.value === expected, value, { timeout: 120000 });
    } catch (error) {
      const shown = await progress().getAttribute("value", { timeout: 2000 }).catch(() => null);
      const statuses = await page.getByRole("alert").allTextContents();
      console.error("FAD154 progress checkpoint mismatch", { expected: value, shown, actionPosts, faultInjected, failureMode, alertCount: statuses.length });
      throw error;
    }
    assert.equal(await progress().getAttribute("value"), String(value));
  }
  async function waitForSavedProgress(response) {
    try {
      await page.locator('[data-import-progress-hydrated="true"]').waitFor({ timeout: 30000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        path: location.pathname,
        importHydration: document.querySelector("[data-import-hydrated]")?.getAttribute("data-import-hydrated"),
        progressHydration: document.querySelector("[data-import-progress-hydrated]")?.getAttribute("data-import-progress-hydrated"),
        savedJobReadFailed: [...document.querySelectorAll('[role="alert"]')]
          .some(alert => alert.textContent.includes("Det sparade importjobbet kunde inte hämtas")),
      })).catch(() => null);
      console.error("FAD154 saved progress did not hydrate", {
        stage, documentNumber, responseStatus: response?.status(), state,
        scriptFailures: scriptFailures.slice(-10),
        browserErrorCount: unexpectedErrors.length,
        reactHydrationError: unexpectedErrors.some(message => /hydration|Minified React error #418/i.test(message)),
      });
      throw error;
    }
  }
  async function enterPreview(source, count) {
    await page.locator('[data-import-hydrated="true"]').waitFor({ timeout: 30000 });
    await page.getByLabel("CSV-innehåll", { exact: true }).fill(source);
    await page.getByRole("button", { name: "2. Förhandsgranska", exact: true }).click();
    await page.getByText(`Förhandsgranskning klar: ${count} rader.`, { exact: true }).waitFor();
  }
  async function jobFromPage() {
    const href = await page.getByRole("link", { name: "Visa sparat resultat", exact: true }).getAttribute("href");
    const id = new URL(href, app).searchParams.get("jobb");
    assert.ok(id);
    return id;
  }

  try {
    await page.goto(app + "/admin/hyresgaster/import");
    await page.getByRole("heading", { name: "Importera befintliga hyresgäster", exact: true }).waitFor();
    await enterPreview(csv, 500);
    stage = "first import";
    failureMode = "lose-committed-response";
    actionPosts = 0;
    await page.route(importPage, interruptImport);
    await page.getByRole("button", { name: "3. Kör import", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Svaret kunde inte bekräftas" }).waitFor({ timeout: 120000 });
    assert.equal(faultInjected, true);
    await assertProgress(50);
    console.log("FAD154: lost committed second batch leaves first acknowledged offset");
    const jobId = await jobFromPage();
    const checkpoint = await admin.from("ImportJob").select("rowResults,sourceRows,status").eq("organizationId", org).eq("id", jobId).single();
    assert.equal(checkpoint.error, null);
    assert.equal(checkpoint.data.rowResults.length, 100, "The lost response already committed the second fifty-row batch");
    assert.equal(checkpoint.data.sourceRows.length, 500, "The remaining source is durable");
    assert.equal(checkpoint.data.status, "RUNNING");

    // Playwright routing disables the browser HTTP cache. Remove it before the
    // fresh document load and the subsequent warm reload. The saved job must
    // supply the confirmed offset without the original textarea or client receipt.
    stage = "resume document load";
    failureMode = "none";
    await page.unroute(importPage, interruptImport);
    await waitForSavedProgress(await page.goto(`${app}/admin/hyresgaster/import?jobb=${encodeURIComponent(jobId)}`));
    await assertProgress(100);
    console.log("FAD154: fresh page restored database offset");
    assert.equal(unexpectedErrors.length, 0, unexpectedErrors.join("\n"));
    // Repeat the saved-job load with the JavaScript cache warm. Both documents
    // must hydrate cleanly before any resumed batch can change the receipt.
    stage = "resume cached document reload";
    await waitForSavedProgress(await page.reload());
    await assertProgress(100);
    assert.equal(unexpectedErrors.length, 0, unexpectedErrors.join("\n"));
    assert.equal(await page.getByLabel("CSV-innehåll", { exact: true }).inputValue(), "");
    stage = "resume batch processing";
    await page.getByRole("button", { name: "Fortsätt importen", exact: true }).click();
    await page.getByText("Import klar: 500 skapade, 0 överhoppade, 0 fel.", { exact: true }).waitFor({ timeout: 120000 });
    await assertProgress(500);
    console.log("FAD154: all durable batches completed");
    const terminal = await admin.from("ImportJob").select("rowResults,sourceRows,sourceExpiresAt,status").eq("organizationId", org).eq("id", jobId).single();
    assert.equal(terminal.error, null);
    assert.equal(terminal.data.status, "COMPLETED");
    assert.equal(terminal.data.rowResults.length, 500);
    assert.equal(new Set(terminal.data.rowResults.map(row => row.contractId)).size, 500, "Each CSV row owns one durable contract receipt");
    assert.equal(terminal.data.sourceRows, null);
    assert.equal(terminal.data.sourceExpiresAt, null);
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."Contract" WHERE "organizationId"=${q(org)} AND "unitId" IN (SELECT id FROM public."Unit" WHERE "propertyId"=${q(prefix)})`), "500");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."AuditEvent" a JOIN public."Contract" c ON c.id=a."entityId" WHERE a.action='register_existing_tenant' AND c."unitId" IN (SELECT id FROM public."Unit" WHERE "propertyId"=${q(prefix)})`), "500");

    // Cancelling an incomplete source must purge it without changing contracts
    // from the completed import. This second source deliberately has row errors.
    stage = "second import navigation";
    await page.goto(app + "/admin/hyresgaster/import");
    const allErrors = [header, ...Array.from({ length: 70 }, (_, index) =>
      `Synthetic;Cancelled;missing-${prefix}-${index};;2026-11-30;8500;`)].join("\n");
    await enterPreview(allErrors, 70);
    await page.getByText("Inga körbara rader.", {exact:false}).waitFor();
    assert.equal(await page.getByRole("button", { name: "3. Kör import", exact: true }).count(),0);
    // Keep all 50 processed rows invalid and put the runnable unit in the cancelled batch.
    const invalidCsv = allErrors.replace(`missing-${prefix}-69`, `${prefix}-cancel`);
    runFixtureSql(`INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
      VALUES (${q(prefix+"-cancel")},${q(org)},${q(prefix)},${q(prefix+"-cancel")},'APARTMENT','Testgatan','Teststad')`);
    await enterPreview(invalidCsv, 70);
    stage = "cancel import";
    failureMode = "reject-before-next-batch";
    actionPosts = 0;
    faultInjected = false;
    await page.route(importPage, interruptImport);
    await page.getByRole("button", { name: "3. Kör import", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Svaret kunde inte bekräftas" }).waitFor({ timeout: 120000 });
    await assertProgress(50);
    const cancelledId = await jobFromPage();
    failureMode = "none";
    await page.unroute(importPage, interruptImport);
    await page.getByRole("button", {name: "Pausa efter pågående del", exact:true}).click();
    await page.getByText(/Pausad. 50 av 70/).waitFor();
    await page.getByRole("button", {name: "Avsluta importen", exact:true}).click();
    await page.getByRole("button", {name: "Bekräfta avslut", exact:true}).click();
    await page.getByText(/Underlaget finns kvar till/).waitFor();
    const stopped = await admin.from("ImportJob").select("status,sourceRows,rowResults").eq("organizationId",org).eq("id",cancelledId).single();
    assert.equal(stopped.error,null);
    assert.equal(stopped.data.status,"FAILED");
    assert.equal(stopped.data.sourceRows.length,70);
    assert.equal(stopped.data.rowResults.length,50);
    await page.getByRole("button", {name:"Radera källunderlaget",exact:true}).click();
    await page.getByRole("button", {name: "Bekräfta radering av underlaget", exact: true}).click();
    await page.getByRole("status").filter({ hasText: "Avbruten av förvaltaren. 0 skapade, 20 obehandlade. Det sparade underlaget har raderats." }).waitFor();
    const cancelled = await admin.from("ImportJob").select("status,sourceRows,rowResults,finishReason").eq("organizationId", org).eq("id", cancelledId).single();
    assert.equal(cancelled.error, null);
    assert.equal(cancelled.data.status, "FAILED");
    assert.equal(cancelled.data.finishReason, "operator");
    assert.equal(cancelled.data.sourceRows, null);
    assert.equal(cancelled.data.rowResults.length, 50);
    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: "Ladda ner felrapport", exact: true }).click();
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(), "import-felrapport.csv");
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const report = Buffer.concat(chunks).toString("utf8");
    assert.equal(report.split("Objektet finns inte.").length - 1, 50, "Every processed error is present in the downloaded report");
    stage = "correction report from saved import";
    await waitForSavedProgress(await page.goto(app + "/admin/hyresgaster/import?jobb=" + encodeURIComponent(cancelledId)));
    await page.locator('[data-import-hydrated="true"]').waitFor({ timeout: 30000 });
    const fileInput = page.getByLabel("CSV-fil (högst 750 kB)", { exact: true });
    const verifySource = page.getByRole("button", { name: "Kontrollera originalfil och mappning", exact: true });
    await fileInput.setInputFiles({ name: "wrong.csv", mimeType: "text/csv", buffer: Buffer.from(invalidCsv.replace("Cancelled", "Wrong")) });
    await page.waitForFunction(() => document.querySelector("#csv")?.value.includes("Wrong"));
    await verifySource.click();
    await page.getByRole("alert").filter({ hasText: "Filen eller kolumnkopplingen stämmer inte" }).waitFor();
    await fileInput.setInputFiles({ name: "original.csv", mimeType: "text/csv", buffer: Buffer.from(invalidCsv) });
    await page.waitForFunction(() => document.querySelector("#csv")?.value.includes("Cancelled"));
    await verifySource.click();
    const restoredEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: "Ladda ner rättningsfil", exact: true }).click();
    const restored = await restoredEvent;
    const restoredChunks = [];
    for await (const chunk of await restored.createReadStream()) restoredChunks.push(chunk);
    assert.equal(Buffer.concat(restoredChunks).toString("utf8"), report, "The saved job recreates the original correction file exactly");
    stage = "explicit reconsideration from saved import";
    const newUnit = prefix + "-new";
    runFixtureSql(`INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
      VALUES (${q(newUnit)},${q(org)},${q(prefix)},${q(newUnit)},'APARTMENT','Testgatan','Teststad')`);
    const retryCsv = [header,
      `Synthetic;Retry;${prefix}-1;${prefix}-new-contract;2026-11-30;8500;retry@example.invalid`,
      `Synthetic;Import;${newUnit};${newUnit};2026-11-30;8500;saved@example.invalid`].join("\n");
    await page.goto(app + "/admin/hyresgaster/import");
    await enterPreview(retryCsv, 2);
    await page.getByRole("button", { name: "3. Kör import", exact: true }).click();
    await page.getByText("Import klar: 1 skapade, 1 överhoppade, 0 fel.", { exact: true }).waitFor({ timeout: 30000 });
    const retryJobId = await jobFromPage();
    const retryBefore = await admin.from("ImportJob").select("rowResults").eq("id", retryJobId).single();
    assert.equal(retryBefore.error, null);
    runFixtureSql(`UPDATE public."Contract" SET status='ENDED' WHERE "organizationId"=${q(org)} AND "unitId"=${q(prefix+"-1")}`);
    await waitForSavedProgress(await page.goto(app + "/admin/hyresgaster/import?jobb=" + encodeURIComponent(retryJobId)));
    await page.locator('[data-import-hydrated="true"]').waitFor({ timeout: 30000 });
    await fileInput.setInputFiles({ name: "retry.csv", mimeType: "text/csv", buffer: Buffer.from(retryCsv) });
    await page.waitForFunction(() => document.querySelector("#csv")?.value.includes("Retry"));
    await verifySource.click();
    const row = page.getByLabel("Överhoppad rad eller felrad att ompröva", { exact: true });
    await row.selectOption("1");
    await page.getByRole("button", { name: "Ompröva vald rad", exact: true }).click();
    await page.getByText("Datarad 1. Avtal skapat.", { exact: true }).waitFor();
    const retryAfter = await admin.from("ImportJob").select("rowResults,sourceRows,sourceExpiresAt").eq("id", retryJobId).single();
    assert.equal(retryAfter.error, null);
    assert.equal(retryAfter.data.rowResults[0].status, "created");
    assert.deepEqual(retryAfter.data.rowResults[1], retryBefore.data.rowResults[1], "Already created row receipt must remain unchanged");
    assert.equal(retryAfter.data.sourceRows, null);
    assert.equal(retryAfter.data.sourceExpiresAt, null);
    assert.equal(unexpectedErrors.length, 0, unexpectedErrors.join("\n"));
    console.log("FAD154 browser E2E passed: 500 rows, lost committed batch response, reload at durable offset, exactly 500 contracts, source purge, cancellation and full error download");
  } finally {
    await context.close();
    await browser.close();
  }
  // The surrounding CI job destroys the isolated Supabase stack and all
  // synthetic contract/account fixtures after assertions; no production target.
}
