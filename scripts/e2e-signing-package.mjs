import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createSigningPdfFixture } from "./fixtures/signing-pdf.mjs";

// Real Next server actions, Supabase Storage and atomic PostgreSQL commands.
// The shared harness owns the throwaway local project and destroys it at job end.
export async function verifySigningPackage({ admin, app, organizationId, tenant, tenantCookies,
  publisherUserId, createAccount, request, runFixtureSql, quoteSql }) {
  const origin = new URL(app);
  assert.equal(origin.hostname, "127.0.0.1");
  assert.equal(origin.protocol, "http:");
  const staff = await createAccount("PackageApprover");
  await request("/mina-sidor", staff.cookies);
  const staffUser = await admin.from("User").select("id,organizationId").eq("email", staff.email).single();
  assert.equal(staffUser.error, null);
  assert.equal(staffUser.data.organizationId, organizationId);
  const role = randomUUID();
  runFixtureSql(`INSERT INTO public."Role"(id,"organizationId",name,slug)
    VALUES(${quoteSql(role)},${quoteSql(organizationId)},'CI package approver',${quoteSql('ci-package-'+role)});
    INSERT INTO public."RolePermission"("roleId",permission) VALUES
      (${quoteSql(role)},'contracts:approve'),(${quoteSql(role)},'contracts:read');
    INSERT INTO public."UserRole"("roleId","userId") VALUES(${quoteSql(role)},${quoteSql(staffUser.data.id)});`);

  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  async function browserChecks(contractId, cookies, check) {
    const browser = await chromium.launch({ headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ["--no-sandbox"] });
    try {
      for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 1000 }]) {
        const context = await browser.newContext({ viewport, acceptDownloads: true });
        await context.addCookies([...cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app })));
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await check(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true,
          `Signing page fits ${viewport.width}px without horizontal clipping`);
        assert.deepEqual(errors, [], `No signing browser exception at ${viewport.width}px`);
        await context.close();
      }
    } finally { await browser.close(); }
  }
  const text = value => value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, entity => {
    const named = { "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">" };
    if (Object.hasOwn(named, entity)) return named[entity];
    return String.fromCodePoint(entity.startsWith("&#x") ? parseInt(entity.slice(3, -1), 16) : Number(entity.slice(2, -1)));
  });
  async function actionForm(contractId, marker) {
    const path = `/admin/avtal/${contractId}/signering`;
    const response = await request(path, staff.cookies);
    assert.equal(response.status, 200, "Staff signing review renders");
    const html = await response.text();
    const form = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map(match => match[0]).find(value => value.includes(marker));
    assert.ok(form, `Signing action ${marker} is present`);
    const fields = [];
    for (const [input] of form.matchAll(/<input\b[^>]*>/gi)) {
      const name = input.match(/\bname="([^"]*)"/i)?.[1];
      const value = input.match(/\bvalue="([^"]*)"/i)?.[1] ?? "";
      if (name && (name.startsWith("$ACTION_") || ["contractId", "versionId"].includes(name))) fields.push([text(name), text(value)]);
    }
    assert.ok(fields.some(([name]) => name.startsWith("$ACTION_")), "Real React action binding");
    return async entries => {
      const body = new FormData();
      for (const [name, value] of fields) body.append(name, value);
      for (const [name, value, filename] of entries) {
        if (filename) body.append(name, value, filename);
        else body.append(name, value);
      }
      const cookie = [...staff.cookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");
      const result = await fetch(app + path, { method: "POST", body, headers: { cookie, origin: app },
        redirect: "manual", signal: AbortSignal.timeout(60000) });
      assert.equal(result.status, 200, "Signing server action returns a rendered result");
      return result.text();
    };
  }
  async function createContract() {
    const contractId = randomUUID();
    const unitId = randomUUID();
    const propertyId = randomUUID();
    runFixtureSql(`
      INSERT INTO public."Property"(id,"organizationId",name,address,city)
      VALUES(${quoteSql(propertyId)},${quoteSql(organizationId)},'CI package','Testgatan','Teststad');
      INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
      VALUES(${quoteSql(unitId)},${quoteSql(organizationId)},${quoteSql(propertyId)},${quoteSql(unitId)},'APARTMENT','Testgatan','Teststad');
      INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber","startDate",status,rent)
      VALUES(${quoteSql(contractId)},${quoteSql(organizationId)},${quoteSql(unitId)},${quoteSql(contractId)},CURRENT_DATE,'APPROVED',5000);
      INSERT INTO public."ContractParty"("contractId","personId",role,"requiredSignature")
      VALUES(${quoteSql(contractId)},${quoteSql(tenant)},'TENANT',true);`);
    return contractId;
  }
  async function currentVersion(contractId) {
    const result = await admin.from("ContractVersion").select("id,documentHash,sourceAssets")
      .eq("contractId", contractId).order("versionNumber", { ascending: false }).limit(1).single();
    assert.equal(result.error, null);
    return result.data;
  }
  async function signFixture(contractId, version) {
    const session = await admin.from("SigningSession").select("id").eq("contractId", contractId)
      .eq("contractVersionId", version.id).eq("status", "OPEN").single();
    assert.equal(session.error, null);
    const signed = await admin.rpc("record_contract_signature", {
      p_signing_session_id: session.data.id, p_person_id: tenant,
      p_document_hash: version.documentHash, p_authentication_method: "email_otp",
      p_evidence: { fixture: "disposable-signing-package" },
    });
    assert.equal(signed.error, null, "Create already-tested canonical signature fixture");
  }
  const pdf = content => new Blob([createSigningPdfFixture(content)], { type: "application/pdf" });
  for (const count of [2, 3, 4, 5]) {
    const contractId = await createContract();
    const publish = await actionForm(contractId, 'name="source"');
    const files = Array.from({ length: count }, (_, index) => pdf(`Package ${count}, file ${index}`));
    const result = await publish(files.map((file, index) => [index ? "attachments" : "source", file, `file-${index}.pdf`]));
    assert.match(result, /Avtalsversionen har publicerats för signering/);
    const version = await currentVersion(contractId);
    assert.equal(version.sourceAssets.length, count);
    if (count === 2) {
      const previous = runFixtureSql(`SELECT jsonb_build_object('status',c.status,'version',c.version,'session',s.id)::text
        FROM public."Contract" c JOIN public."SigningSession" s ON s."contractId"=c.id AND s.status='OPEN'
        WHERE c.id=${quoteSql(contractId)}`);
      const replace = await actionForm(contractId, 'name="source"');
      const rejected = await replace([["source", files[0], "avtal.pdf"],
        ["attachments", new Blob(["%PDF-1.7\ntruncated\n%%EOF\n"], { type: "application/pdf" }), "broken.pdf"]]);
      assert.match(rejected, /broken.pdf: filen måste vara en läsbar PDF/);
      await browserChecks(contractId, staff.cookies, async page => {
        await page.goto(`${app}/admin/avtal/${contractId}/signering`, { waitUntil: "networkidle" });
        await page.getByLabel("Avtalsfil", { exact: true }).setInputFiles({ name: "avtal.pdf", mimeType: "application/pdf", buffer: createSigningPdfFixture() });
        await page.getByLabel("Bilagor", { exact: true }).setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\ntruncated\n%%EOF\n") });
        await page.getByRole("button", { name: "Publicera signeringsunderlag", exact: true }).click();
        await page.getByText(/broken.pdf: filen måste vara en läsbar PDF/).waitFor({ state: "visible" });
        assert.equal(await page.getByRole("link", { name: "Avtalsfil · file-0.pdf", exact: true }).isVisible(), true);
      });
      assert.equal((await currentVersion(contractId)).id, version.id, "Rejected replacement preserves old version");
      assert.equal(runFixtureSql(`SELECT jsonb_build_object('status',c.status,'version',c.version,'session',s.id)::text
        FROM public."Contract" c JOIN public."SigningSession" s ON s."contractId"=c.id AND s.status='OPEN'
        WHERE c.id=${quoteSql(contractId)}`), previous, "Rejected replacement preserves status and active session");
    }
    await signFixture(contractId, version);
    const finalize = await actionForm(contractId, "Kontrasignera avtalet");
    const results = await Promise.all([finalize([["confirm", "1"]]), finalize([["confirm", "1"]])]);
    for (const body of results) assert.match(body, /Avtalet har kontrasignerats/);
    const documents = await admin.from("Document").select("id,storageKey,sha256").eq("contractId", contractId).eq("storageBucket", "signed-contracts");
    assert.equal(documents.error, null);
    assert.equal(documents.data.length, count, "One immutable document per source, no duplicates on concurrent completion");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."EvidenceReport" WHERE "contractVersionId"=${quoteSql(version.id)}`), "1");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."ContractSignature" WHERE "contractVersionId"=${quoteSql(version.id)}`), "1");
    const evidence = await request(`/mina-sidor/avtal/${contractId}/signeringsbevis/${version.id}`, tenantCookies);
    assert.equal(evidence.status, 200);
    assert.match(evidence.headers.get("cache-control"), /private.*no-store/);
    assert.equal((await evidence.json()).verifiedAssets.length, count);
    const denied = await request(`/mina-sidor/avtal/${contractId}/signeringsbevis/${version.id}`);
    assert.equal(denied.status, 404);
    for (const document of documents.data) {
      const response = await request(`/mina-sidor/dokument/${document.id}/fil?ladda-ner=1`, tenantCookies);
      assert.equal(response.status, 303);
      const download = await fetch(response.headers.get("location"));
      assert.equal(download.status, 200);
      assert.equal(hash(Buffer.from(await download.arrayBuffer())), document.sha256);
    }
    if (count === 5) {
      await browserChecks(contractId, tenantCookies, async page => {
        await page.goto(`${app}/mina-sidor/avtal/${contractId}`, { waitUntil: "networkidle" });
        assert.equal(await page.getByText("Du har signerat avtalet.", { exact: true }).isVisible(), true);
        for (const [index, asset] of version.sourceAssets.entries()) {
          const label = index ? `Bilaga: ${asset.name}` : "Slutlig avtalsfil";
          const pending = page.waitForEvent("download");
          await page.getByRole("link", { name: label, exact: true }).click();
          const download = await pending;
          assert.equal(hash(await readFile(await download.path())), asset.sha256, `Browser downloads readable PDF ${index}`);
        }
        const pending = page.waitForEvent("download");
        await page.getByRole("link", { name: "Ladda ner signeringsbevis", exact: true }).click();
        const proof = JSON.parse(await readFile(await (await pending).path(), "utf8"));
        assert.equal(proof.contractVersionId, version.id);
        assert.equal(proof.verifiedAssets.length, count);
      });
    }
    if (count === 2) {
      for (const [bucket, key, expectedHash] of [
        ["contract-drafts", version.sourceAssets[0].key, version.sourceAssets[0].sha256],
        ["signed-contracts", documents.data[0].storageKey, documents.data[0].sha256],
      ]) {
        const storage = admin.storage.from(bucket);
        const changed = await storage.update(key, pdf("must not replace"), { contentType: "application/pdf" });
        assert.ok(changed.error, "Bound bytes cannot be replaced even by a service upload");
        const removed = await storage.remove([key]);
        assert.ok(removed.error, "Bound bytes cannot be removed even by a service delete");
        const after = await storage.download(key);
        assert.equal(after.error, null);
        assert.equal(hash(Buffer.from(await after.data.arrayBuffer())), expectedHash, "Rejected storage mutation preserves bytes");
      }
    }
    const activated = await staff.client.rpc("activate_signed_contract", {
      p_contract_id: contractId, p_idempotency_key: randomUUID(), p_request_hash: hash(Buffer.from(contractId)),
    });
    assert.equal(activated.error, null, "Complete verified package may activate");
  }
  for (const fault of ["missing-primary", "missing-attachment", "wrong-hash", "invalid-pdf"]) {
    const contractId = await createContract();
    const assets = [];
    for (let index = 0; index < 2; index++) {
      const content = fault === "invalid-pdf" && index === 1
        ? new Blob(["%PDF-1.7\nnot a document\n%%EOF\n"], { type: "application/pdf" }) : pdf(`Legacy fixture ${index}`);
      const key = `${organizationId}/${contractId}/${randomUUID()}.pdf`;
      if (!(fault === "missing-primary" && index === 0) && !(fault === "missing-attachment" && index === 1)) {
        const upload = await admin.storage.from("contract-drafts").upload(key, content);
        assert.equal(upload.error, null);
      }
      assets.push({ key, name: `file-${index}.pdf`, sha256: fault === "wrong-hash" && index === 1
        ? "e".repeat(64) : hash(Buffer.from(await content.arrayBuffer())) });
    }
    const published = await admin.rpc("publish_contract_signing_source", { p_organization_id: organizationId,
      p_contract_id: contractId, p_actor_user_id: publisherUserId, p_assets: assets });
    assert.equal(published.error, null, "Construct corrupt historical manifest only in the disposable database");
    const version = await currentVersion(contractId);
    await signFixture(contractId, version);
    const finalize = await actionForm(contractId, "Kontrasignera avtalet");
    const rejected = await finalize([["confirm", "1"]]);
    assert.doesNotMatch(rejected, /Avtalet har kontrasignerats/);
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."Contract" WHERE id=${quoteSql(contractId)} AND status='SIGNED' AND "landlordCountersignedAt" IS NULL`), "1");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."EvidenceReport" WHERE "contractVersionId"=${quoteSql(version.id)}`), "0");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."ContractSignature" WHERE "contractVersionId"=${quoteSql(version.id)}`), "1");
    const bypass = await staff.client.rpc("finalize_contract_signing_source", { p_contract_id: contractId, p_version_id: version.id });
    assert.equal(bypass.error?.message, "verified_signing_package_required", "Direct authenticated RPC cannot bypass byte verification");
  }
  console.log("Signing package E2E passed: real publication, rejected replacement, 1–4 attachments, concurrent completion, private downloads/proof, immutable storage and corrupt package rejection");
}
