import { verifyContacts } from "./e2e-contact-import.mjs";
import assert from "node:assert/strict";
import { maintenanceFixtureNumber } from "./lib/maintenance-fixtures.mjs";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createHash, randomUUID } from "node:crypto";
import { createSigningPdfFixture } from "./fixtures/signing-pdf.mjs";
import { verifySigningPackage } from "./e2e-signing-package.mjs";
import { verifyListingMediaRuntime } from "./e2e-listing-media.mjs";
import { verifyImportBrowser } from "./e2e-import.mjs";
import { verifyRentalOccupancyBrowser } from "./e2e-rental-occupancy.mjs";
import { verifyInternalTransferBrowser } from "./e2e-internal-transfer.mjs";
import { verifySavedStateBrowser } from "./e2e-saved-state.mjs";
import { verifyInvitationRecovery } from "./e2e-invitation-recovery.mjs";
import { verifyOperationalRecovery } from "./e2e-operational-recovery.mjs";
import { verifyMoveOutBrowser } from "./e2e-move-out.mjs";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";

function localOrigin(value) {
  const url = new URL(value);
  assert.equal(url.protocol, "http:");
  assert.equal(url.hostname, "127.0.0.1", "Auth fixtures require a local disposable environment");
  return url.origin;
}

const app = localOrigin(process.env.E2E_BASE_URL);
const supabase = localOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SECRET_KEY;
assert.ok(publishableKey && serviceKey, "Local Supabase credentials are required");
const admin = createClient(supabase, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function createCookieAuthClient(cookies) {
  return createServerClient(supabase, publishableKey, {
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: changes => changes.forEach(({ name, value }) => cookies.set(name, value)),
    },
  });
}

async function createAccount(name, owner = false) {
  const email = `faddebo-${randomUUID()}@example.com`;
  const password = `Aa9!${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { first_name: name, last_name: "CITest" },
  });
  assert.ok(!error && data.user, `Create ${name} fixture: ${error?.code ?? "missing user"}`);

  if (owner) {
    const profile = await admin.rpc("bootstrap_faddebo_owner", {
      p_email: email,
      p_first_name: name,
      p_last_name: "CITest",
    });
    assert.ok(!profile.error && profile.data?.role === "superadmin",
      `Provision owner fixture: ${profile.error?.code ?? "unexpected role"}`);
  }

  const cookies = new Map();
  const client = createCookieAuthClient(cookies);
  const session = await client.auth.signInWithPassword({ email, password });
  assert.ok(!session.error && session.data.session, `Sign in ${name}: ${session.error?.code}`);
  assert.ok(cookies.size, `Write ${name} session cookies`);
  return { cookies, email, password, client };
}

async function request(path, cookies = new Map(), method = "GET") {
  const cookie = [...cookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");
  const response = await fetch(app + path, {
    method,
    headers: { cookie, origin: app },
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(";", 1)[0];
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    const value = decodeURIComponent(pair.slice(separator + 1));
    if (value) cookies.set(name, value);
    else cookies.delete(name);
  }
  return response;
}

async function expectRedirect(path, target, cookies, method) {
  const response = await request(path, cookies, method);
  assert.ok([303, 307, 308].includes(response.status), `${path} redirect: ${response.status}`);
  assert.equal(new URL(response.headers.get("location"), app).href, new URL(target, app).href);
  await response.body?.cancel();
}

async function expectPage(path, heading, cookies) {
  const response = await request(path, cookies);
  assert.equal(response.status, 200, path);
  assert.match(await response.text(), heading, path);
}

function loginHref(target) {
  return "/logga-in?" + new URLSearchParams({ next: target });
}

for (const path of [
  "/admin",
  "/admin/ansokningar?status=SUBMITTED",
  "/mina-sidor",
  "/mina-sidor/avtal",
  "/mina-sidor/felanmalan/ny",
  "/mina-sidor/meddelanden",
  "/entreprenor/kalender?manad=2026-12",
]) {
  await expectRedirect(path, loginHref(path));
}

const { cookies: applicant, email: applicantEmail, password: applicantPassword, client: applicantClient } = await createAccount("Sokande");
await expectPage("/mina-sidor", /<h1[^>]*>Hej (?:<!-- -->)?Sokande/, applicant);
await expectRedirect("/admin", "/mina-sidor", applicant);
await expectRedirect("/entreprenor/kalender?manad=2026-12", "/mina-sidor", applicant);

const { cookies: owner, email: ownerEmail, password: ownerPassword } = await createAccount("Agare", true);
await expectPage("/admin", /<h1[^>]*>Översikt<\/h1>/, owner);
await expectPage("/admin/hyresgaster?q=Agare", /<h1[^>]*>Hyresgäster &amp; personer<\/h1>/, owner);
await expectRedirect("/mina-sidor", "/admin", owner);
await expectRedirect("/entreprenor/kalender?manad=2026-12", "/admin", owner);

async function verifyAdminFilterNavigation(page) {
  const expectSelected = (name, value) =>
    page.locator(`select[name="${name}"] option[value="${value}"]:checked`).waitFor({ state: "attached" });

  await page.goto(app + "/admin/annonser");
  await page.getByRole("link", { name: "Utkast", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("status") === "DRAFT");
  await expectSelected("status", "DRAFT");
  await page.getByRole("searchbox", { name: "Sök annons", exact: true }).fill("CI filter");
  await page.getByRole("button", { name: "Filtrera", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("q") === "CI filter");
  assert.equal(new URL(page.url()).searchParams.get("status"), "DRAFT");

  await page.goto(app + "/admin/arbetsorder");
  await page.getByRole("link", { name: "Fakturerade utan fakturaunderlag", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("status") === "invoiced_missing_reference");
  await expectSelected("status", "invoiced_missing_reference");
  await page.getByRole("searchbox", { name: "Sök rubrik eller ordernummer", exact: true }).fill("CI filter");
  await page.getByRole("button", { name: "Visa arbetsorder", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("q") === "CI filter");
  assert.equal(new URL(page.url()).searchParams.get("status"), "invoiced_missing_reference");

  await page.goto(app + "/admin/visningar");
  await page.getByRole("link", { name: "Visa alla tider", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("period") === "all");
  await expectSelected("period", "all");
  await page.getByRole("button", { name: "Visa visningar", exact: true }).click();
  await page.waitForURL(url => url.searchParams.has("sidstorlek"));
  assert.equal(new URL(page.url()).searchParams.get("period"), "all");
  await page.goBack();
  await page.waitForURL(app + "/admin/visningar?period=all");
  await expectSelected("period", "all");
  await page.goBack();
  await page.waitForURL(app + "/admin/visningar");
  await expectSelected("period", "upcoming");

  await page.locator('select[name="period"]').selectOption("past");
  await page.getByRole("button", { name: "Visa visningar", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("period") === "past");
  await expectSelected("period", "past");

  console.log("Admin filter E2E passed: quick choices, form submission and browser history keep the active selection");
}

const loginBrowser = await chromium.launch();
try {
  for (const scenario of [
    { path: "/mina-sidor/ansokningar", heading: "Mina ansökningar", email: applicantEmail, password: applicantPassword, viewport: { width: 375, height: 812 } },
    { path: "/admin/hyresgaster?q=Agare", heading: "Hyresgäster & personer", email: ownerEmail, password: ownerPassword },
  ]) {
    const page = await loginBrowser.newPage({ viewport: scenario.viewport });
    await page.goto(app + scenario.path);
    assert.equal(new URL(page.url()).searchParams.get("next"), scenario.path);
    const submit = page.getByRole("button", { name: "Logga in", exact: true });
    const loginForm = page.locator("form").filter({ has: submit });
    await loginForm.getByLabel("E-postadress", { exact: true }).fill(scenario.email);
    await loginForm.getByLabel("Lösenord", { exact: true }).fill(scenario.password);
    await submit.click();
    await page.waitForURL(app + scenario.path);
    await page.getByRole("heading", { name: scenario.heading, exact: true }).waitFor();
    if (scenario.email === ownerEmail) await verifyAdminFilterNavigation(page);
    await page.close();
  }
} finally {
  await loginBrowser.close();
}

console.log("Auth E2E passed: protected login links keep their destination and search filters");
console.log("Auth E2E passed: anonymous, applicant, owner and logout");

// Submit the server-rendered React action form as an anonymous browser would.
// This test uses the disposable loopback database guarded at the top of this file.
function decodeAttribute(value) {
  return value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, entity => {
    const named = {"&amp;":"&","&quot;":'"',"&apos;":"'","&lt;":"<","&gt;":">"};
    if (Object.hasOwn(named,entity)) return named[entity];
    if (entity.startsWith("&#x")) return String.fromCodePoint(parseInt(entity.slice(3,-1),16));
    if (entity.startsWith("&#")) return String.fromCodePoint(Number(entity.slice(2,-1)));
    return entity;
  });
}
async function postGuestForm(path, values) {
  const page = await request(path);
  assert.equal(page.status,200,path);
  const html = await page.text();
  const formHtml = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map(x=>x[0]).find(x=>x.includes('name="operationId"'));
  assert.ok(formHtml, "Guest form missing: "+path);
  const form = new FormData();
  for(const [tag] of formHtml.matchAll(/<input\b[^>]*>/gi)){
    const name = tag.match(/\bname="([^"]*)"/i)?.[1];
    const value = tag.match(/\bvalue="([^"]*)"/i)?.[1] ?? "";
    if(name&&(name.startsWith("$ACTION_")||name==="operationId"||name==="listingSlug"||name==="website"))form.append(decodeAttribute(name),decodeAttribute(value));
  }
  assert.ok([...form.keys()].some(x=>x.startsWith("$ACTION_")),"React server-action binding missing");
  assert.ok(form.get("operationId"),"Guest operation ID missing");
  for(const [name,value] of Object.entries(values))form.set(name,value);
  const response = await fetch(app+path,{method:"POST",body:form,headers:{origin:app},redirect:"manual",signal:AbortSignal.timeout(30000)});
  const body=await response.text();
  assert.ok(response.status===200||response.status===303,"Guest form HTTP "+response.status+" "+path);
  assert.ok(!body.includes("Anmälan kunde inte bekräftas"),"Guest form returned failure: "+path);
}
const guestEmail="guest-"+randomUUID()+"@example.invalid";
const guestFields={name:"Guest CI Test",email:guestEmail,phone:"0701234567",city:"Vadstena"};
await postGuestForm("/felanmalan",{...guestFields,address:"Okänd testadress",apartmentNumber:"1101",commonArea:"no",masterKey:"yes",description:"Detta är ett test av felanmälan."});
await postGuestForm("/intresseanmalan",{...guestFields,rooms:"2",maxRent:"9000",moveIn:"Flexibel",householdSize:"2",wishes:"Testönskemål",listingSlug:""});
const intake = await admin.from("PublicIntake").select("id,kind,maintenanceRequestId,needsLinking,requestedMasterKey,masterKeyVerified").eq("email",guestEmail);
assert.equal(intake.error,null,"Read guest intake fixtures");
assert.equal(intake.data.length,2,"Both guest forms were persisted");
const guestCase=intake.data.find(row=>row.kind==="maintenance");
assert.ok(guestCase?.maintenanceRequestId && guestCase.needsLinking && guestCase.requestedMasterKey && !guestCase.masterKeyVerified,"Guest address and key controls");
await expectPage("/admin/felanmalan?arende="+encodeURIComponent(guestCase.maintenanceRequestId),/Guest CI Test/,owner);
await expectPage("/admin/intresseanmalningar",/Guest CI Test/,owner);
await expectRedirect("/admin/intresseanmalningar","/mina-sidor",applicant);
const guestMail=await admin.from("OutboxEvent").select("id").in("aggregateId",[guestCase.maintenanceRequestId,intake.data.find(row=>row.kind==="interest").id]).in("eventType",["maintenance.mail.internal","maintenance.mail.receipt","interest.mail.internal","interest.mail.receipt"]);
assert.equal(guestMail.error,null);
assert.equal(guestMail.data.length,4,"All four guest mail jobs persisted");
console.log("Guest E2E passed: both anonymous forms, owner views and four transactional mail jobs");


const recoveryTarget = await createAccount("RecoveryTarget");
const recoveryVisitor = await createAccount("RecoveryVisitor");
const targetIdentity = await recoveryTarget.client.auth.getUser();
const visitorIdentity = await recoveryVisitor.client.auth.getUser();
assert.ok(targetIdentity.data.user?.id && visitorIdentity.data.user?.id);
assert.notEqual(targetIdentity.data.user.id, visitorIdentity.data.user.id);

const { data: recoveryLink, error: recoveryLinkError } = await admin.auth.admin.generateLink({
  type: "recovery",
  email: recoveryTarget.email,
});
assert.ok(!recoveryLinkError && recoveryLink.properties.hashed_token, "Generate a local Auth recovery link");
const recoveryPath = "/auth/confirm?" + new URLSearchParams({
  type: "recovery",
  token_hash: recoveryLink.properties.hashed_token,
});
const recoveryResponse = await request(recoveryPath, recoveryVisitor.cookies);
assert.equal(recoveryResponse.status, 307);
assert.equal(new URL(recoveryResponse.headers.get("location"), app).pathname, "/aterstall-losenord");
assert.equal(recoveryVisitor.cookies.get("faddebo-recovery-account"), targetIdentity.data.user.id);
await recoveryResponse.body?.cancel();
const verifiedRecovery = await createCookieAuthClient(recoveryVisitor.cookies).auth.getUser();
assert.equal(verifiedRecovery.data.user?.id, targetIdentity.data.user.id);

const replayCookies = new Map();
const reusedRecovery = await request(recoveryPath, replayCookies);
assert.equal(reusedRecovery.status, 307);
const expiredRecovery = new URL(reusedRecovery.headers.get("location"), app);
assert.equal(expiredRecovery.pathname + expiredRecovery.search, "/glomt-losenord?utgangen=1");
assert.equal((await createCookieAuthClient(replayCookies).auth.getUser()).data.user, null);
const retryPage = await request(expiredRecovery.pathname + expiredRecovery.search, replayCookies);
assert.equal(retryPage.status, 200);
assert.match(await retryPage.text(), /Återställningslänken saknas eller har gått ut/);
assert.ok(!reusedRecovery.headers.getSetCookie().some(cookie => cookie.startsWith("faddebo-recovery-account=")));
await reusedRecovery.body?.cancel();
console.log("Auth recovery E2E passed: verified target replaces prior session and link reuse is denied");

const quotaSubject = randomUUID();

async function signingQuotaAttempt(subject) {
  const { data, error } = await admin.rpc("consume_rate_limit", {
    p_scope: "signing_otp_issue",
    p_subject: subject,
    p_limit: 5,
    p_window_seconds: 600,
  });
  assert.equal(error, null, "Consume the signing issue quota");
  assert.equal(typeof data?.allowed, "boolean");
  return data.allowed;
}

const concurrentQuota = await Promise.all(Array.from({ length: 12 }, () => signingQuotaAttempt(quotaSubject)));
assert.equal(concurrentQuota.filter(Boolean).length, 5, "Parallel requests share exactly five signing issues");
assert.equal(await signingQuotaAttempt(quotaSubject), false, "The exhausted quota stays exhausted");
assert.equal(await signingQuotaAttempt(randomUUID()), true, "Another person has a separate quota");
console.log("Signing quota E2E passed: parallel issue requests share the per-person allowance");

const { data: billingPerson, error: billingPersonError } = await admin.from("Person")
  .select("id,organizationId").eq("email", ownerEmail).single();
assert.ok(!billingPersonError && billingPerson, `Load invoice fixture person: ${billingPersonError?.code}`);

async function invoiceFixture(creditsInvoiceId = null) {
  const externalId = randomUUID();
  const { data, error } = await admin.rpc("persist_external_invoice", {
    p_organization_id: billingPerson.organizationId,
    p_external_system: "ci-fad-206",
    p_entity_type: creditsInvoiceId ? "credit_note" : "invoice",
    p_external_id: externalId,
    p_person_id: billingPerson.id,
    p_contract_id: null,
    p_unit_id: null,
    p_credits_invoice_id: creditsInvoiceId,
    p_status: "DRAFT",
    p_invoice: {
      invoiceNumber: externalId,
      invoiceDate: "2026-01-01",
      dueDate: "2026-02-01",
      totalAmount: creditsInvoiceId ? -100 : 100,
      isCreditNote: Boolean(creditsInvoiceId),
    },
  });
  assert.ok(!error && data?.status === "created" && data.invoiceId,
    `Create invoice fixture: ${error?.code ?? data?.reason ?? "missing invoice"}`);
  return { id: data.invoiceId, externalId };
}

const originalInvoice = await invoiceFixture();
const creditInvoice = await invoiceFixture(originalInvoice.id);
const key = randomUUID();
const { error: apiKeyError } = await admin.from("ApiKey").insert({
  organizationId: billingPerson.organizationId,
  name: "CI invoice acceptance",
  keyPrefix: key.slice(0, 8),
  keyHash: createHash("sha256").update(key).digest("hex"),
  scopes: ["invoices:read", "invoices:write", "contracts:read", "units:read", "listings:read"],
});
assert.equal(apiKeyError, null, "Create the disposable invoice read key");

async function readInvoiceApi(path) {
  const response = await fetch(app + path, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, 200, path);
  return (await response.json()).data;
}

const creditDetail = await readInvoiceApi(`/api/v1/invoices/${creditInvoice.id}`);
const invoiceList = await readInvoiceApi(`/api/v1/invoices?person_id=${billingPerson.id}`);
for (const record of [creditDetail, invoiceList.find(item => item.id === creditInvoice.id)]) {
  assert.equal(record?.is_credit_note, true);
  assert.equal(record.credits_invoice_id, originalInvoice.id);
  assert.ok(record.external_references.some(ref => ref.entity_type === "credit_note" && ref.external_id === creditInvoice.externalId));
}
const original = invoiceList.find(item => item.id === originalInvoice.id);
assert.equal(original?.credits_invoice_id, null);
assert.ok(original.external_references.some(ref => ref.entity_type === "invoice" && ref.external_id === originalInvoice.externalId));
console.log("Invoice API E2E passed: authenticated credit detail and list expose the original invoice link");

const webhookFixturePrefix = randomUUID();
const subscriptions = Array.from({ length: 501 }, (_, index) => ({
  id: `${webhookFixturePrefix}-${String(index).padStart(3, "0")}`,
  organizationId: billingPerson.organizationId,
  url: `https://example.invalid/${webhookFixturePrefix}/${index}`,
  secret: randomUUID(),
  events: ["contract.signed"],
  isActive: false,
  createdAt: index === 500 ? "2098-01-01" : "2099-01-01",
}));
const { error: subscriptionError } = await admin.from("WebhookSubscription").insert(subscriptions);
assert.equal(subscriptionError, null, "Seed 501 disposable subscriptions");

const lastSubscription = subscriptions[500];
const { error: deliveryError } = await admin.from("WebhookDelivery").insert(
  Array.from({ length: 7 }, () => ({
    organizationId: billingPerson.organizationId,
    subscriptionId: lastSubscription.id,
    eventId: randomUUID(),
    eventType: "contract.signed",
    payload: {},
    status: "DELIVERED",
  })),
);
assert.equal(deliveryError, null, "Seed seven completed deliveries on the final page");

const webhookPage = await request("/admin/webhooks?subscriptions=11&sidstorlek=50", owner);
assert.equal(webhookPage.status, 200, "Open the authenticated final subscription page");
const webhookHtml = await webhookPage.text();
const subscriptionSection = webhookHtml.split('<section aria-labelledby="prenumerationer"')[1]?.split("</section>")[0];
assert.ok(subscriptionSection?.includes(lastSubscription.url), "The final subscription is reachable");
assert.match(subscriptionSection, /7(?:<!-- -->)? leveranser/, "The final subscription includes its delivery count");
assert.ok(!subscriptionSection.includes(subscriptions[0].url), "The first page is excluded");
console.log("Webhook count E2E passed: final subscription page includes the exact delivery count");

await expectRedirect("/api/auth/logout", "/", owner, "POST");
await expectRedirect("/admin", loginHref("/admin"), owner);

const projectId = readFileSync("supabase/config.toml", "utf8")
  .match(/^project_id = "(faddebo-ci-\d+-\d+-e2e)"$/m)?.[1];
assert.ok(projectId && process.env.CRON_SECRET, "Storage fixture requires an isolated CI database and cron secret");

const expiredObject = `${randomUUID()}.pdf`;
const freshObject = `${randomUUID()}.pdf`;
const staging = admin.storage.from("maintenance-staging");
const finalFiles = admin.storage.from("maintenance-files");
const fixturePdf = new Blob([createSigningPdfFixture()], { type: "application/pdf" });
for (const [bucket, path] of [[staging, expiredObject], [staging, freshObject], [finalFiles, expiredObject]]) {
  const { error } = await bucket.upload(path, fixturePdf);
  assert.equal(error, null, "Upload a disposable cleanup fixture");
}

// Age only the synthetic object metadata inside the disposable CI container.
const agedBuckets = execFileSync("docker", [
  "exec", `supabase_db_${projectId}`, "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1", "-c",
  `UPDATE storage.objects SET created_at = now() - interval '4 hours'
   WHERE name = '${expiredObject}' AND bucket_id IN ('maintenance-staging', 'maintenance-files')
   RETURNING bucket_id`,
], { encoding: "utf8", timeout: 10000 }).trim().split("\n").sort();
assert.deepEqual(agedBuckets, ["maintenance-files", "maintenance-staging"]);

const cleanupResponse = await fetch(`${app}/api/internal/webhooks/process`, {
  headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
  signal: AbortSignal.timeout(20000),
});
assert.equal(cleanupResponse.status, 200);
assert.equal((await cleanupResponse.json()).cleanup.maintenance.removed, 1);

const { data: remainingStaged, error: remainingError } = await staging.list("", { search: expiredObject });
assert.equal(remainingError, null);
assert.ok(!remainingStaged.some(object => object.name === expiredObject), "The expired staged object is gone");
for (const [bucket, path] of [[staging, freshObject], [finalFiles, expiredObject]]) {
  const { data, error } = await bucket.download(path);
  assert.ok(!error && data?.size === fixturePdf.size, "Current staging and final files stay readable");
}
console.log("Maintenance staging cleanup E2E passed: expired bytes removed while fresh and final files remain");

const { data: attachmentOwner, error: attachmentOwnerError } = await admin.from("Person")
  .select("id,organizationId").eq("email", applicantEmail).single();
assert.ok(!attachmentOwnerError && attachmentOwner, "Load the disposable attachment owner");

const runFixtureSql = (sql) => execFileSync("docker", [
  "exec", `supabase_db_${projectId}`, "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1", "-c", sql,
], { encoding: "utf8", timeout: 10000 }).trim();
const quoteSql = (value) => "'" + String(value).replaceAll("'", "''") + "'";
const maintenanceId = randomUUID();
assert.equal(runFixtureSql(`${maintenanceFixtureNumber(quoteSql(attachmentOwner.organizationId))}
  INSERT INTO public."MaintenanceRequest"
  (id, "organizationId", "personId", "requestNumber", category, title, description)
  SELECT ${quoteSql(maintenanceId)}, ${quoteSql(attachmentOwner.organizationId)},
    ${quoteSql(attachmentOwner.id)}, "value", 'OTHER', 'CI attachment', 'CI attachment'
  FROM maintenance_fixture_number
  RETURNING id`), maintenanceId);

const documentId = randomUUID();
const attachmentPath = `${attachmentOwner.organizationId}/${attachmentOwner.id}/${maintenanceId}/fixture.pdf`;
const { error: attachmentError } = await finalFiles.upload(attachmentPath, fixturePdf);
assert.equal(attachmentError, null);
const { error: documentError } = await admin.from("Document").insert({
  id: documentId,
  organizationId: attachmentOwner.organizationId,
  personId: attachmentOwner.id,
  maintenanceRequestId: maintenanceId,
  storageBucket: "maintenance-files",
  storageKey: attachmentPath,
  type: "OTHER",
  title: "CI attachment",
  fileName: "fixture.pdf",
  mimeType: fixturePdf.type,
  sizeBytes: fixturePdf.size,
  sha256: createHash("sha256").update(Buffer.from(await fixturePdf.arrayBuffer())).digest("hex"),
});
assert.equal(documentError, null);

const fileRoute = `/mina-sidor/dokument/${documentId}/fil`;
const { cookies: otherApplicant } = await createAccount("AnotherApplicant");
const denied = await request(fileRoute, otherApplicant);
assert.equal(denied.status, 404);
assert.equal(denied.headers.get("location"), null);
await denied.body?.cancel();

async function getAttachmentLocation() {
  const redirect = await request(fileRoute, applicant);
  assert.equal(redirect.status, 303);
  assert.match(redirect.headers.get("cache-control") ?? "", /no-store/i);
  const url = new URL(redirect.headers.get("location"));
  assert.equal(url.origin, supabase);
  return url.href;
}

const beforeExpiry = await getAttachmentLocation();
const firstDownload = await fetch(beforeExpiry, { signal: AbortSignal.timeout(10000) });
assert.equal(firstDownload.status, 200);
assert.equal(await firstDownload.text(), await fixturePdf.text());

await delay(62000);
const expiredDownload = await fetch(beforeExpiry, { signal: AbortSignal.timeout(10000) });
assert.ok(!expiredDownload.ok, "The original signed link expires in Storage");
await expiredDownload.body?.cancel();
const renewedLocation = await getAttachmentLocation();
assert.notEqual(renewedLocation, beforeExpiry);
const renewedDownload = await fetch(renewedLocation, { signal: AbortSignal.timeout(10000) });
assert.equal(renewedDownload.status, 200);
assert.equal(await renewedDownload.text(), await fixturePdf.text());

assert.equal(runFixtureSql(`UPDATE public."Document" SET "archivedAt" = now()
  WHERE id = ${quoteSql(documentId)} RETURNING id`), documentId);
const archived = await request(fileRoute, applicant);
assert.equal(archived.status, 404);
assert.equal(archived.headers.get("location"), null);
await archived.body?.cancel();
console.log("Private attachment E2E passed: download, expiry, renewal, ownership and archived access");

const invitedPersonId = randomUUID();
const inviteEmail = `ci-invite-${invitedPersonId}@example.invalid`;
assert.equal(runFixtureSql(`INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email)
  VALUES (${quoteSql(invitedPersonId)}, ${quoteSql(billingPerson.organizationId)}, 'Invited', 'CITest',
    ${quoteSql(inviteEmail)}) RETURNING id`), invitedPersonId);

async function issueInvitation(expiresAt) {
  const tokenHash = createHash("sha256").update(randomUUID()).digest("hex");
  const { data, error } = await admin.rpc("create_person_invitation", {
    p_organization_id: billingPerson.organizationId,
    p_person_id: invitedPersonId,
    p_token_hash: tokenHash,
    p_expires_at: expiresAt.toISOString(),
  });
  assert.ok(!error && data?.id, `Issue disposable invitation: ${error?.code}`);
  return tokenHash;
}

const { data: invitedAuth, error: invitedAuthError } = await admin.auth.admin.createUser({
  email: inviteEmail,
  email_confirm: true,
  user_metadata: { claim_mode: "invitation" },
});
assert.ok(!invitedAuthError && invitedAuth.user, `Create confirmed invitation identity: ${invitedAuthError?.code}`);

async function claimInvitation(tokenHash) {
  const { data, error } = await admin.rpc("claim_invitation", {
    p_token_hash: tokenHash, p_auth_user_id: invitedAuth.user.id,
  });
  assert.equal(error, null, "Claim the disposable invitation via the service RPC");
  return data;
}

const expiredInvite = await issueInvitation(new Date(Date.now() - 60000));
assert.equal((await claimInvitation(expiredInvite)).error, "invitation_expired");
const inviteExpiry = new Date(Date.now() + 600000);
const supersededInvite = await issueInvitation(inviteExpiry);
const replacementInvite = await issueInvitation(inviteExpiry);
assert.equal((await claimInvitation(supersededInvite)).error, "invitation_revoked");

const claims = await Promise.all([claimInvitation(replacementInvite), claimInvitation(replacementInvite)]);
const accepted = claims.filter(result => result.ok === true);
assert.equal(accepted.length, 1, "One concurrent claim accepts the replacement");
assert.equal(accepted[0].personId, invitedPersonId);
assert.equal(claims.find(result => result.ok === false)?.error, "invitation_already_used");
const linkedAccounts = runFixtureSql(`SELECT count(*) FROM public."User"
  WHERE "personId" = ${quoteSql(invitedPersonId)} AND "organizationId" = ${quoteSql(billingPerson.organizationId)}`);
assert.equal(linkedAccounts, "1");
console.log("Invitation E2E passed: expiry, replacement revocation and one account after parallel claims");

const signingContractId = randomUUID();
const signingPropertyId = randomUUID();
const signingUnitId = randomUUID();
const signingOrg = attachmentOwner.organizationId;
runFixtureSql(`
  BEGIN;
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (${quoteSql(signingPropertyId)}, ${quoteSql(signingOrg)}, 'Signing CI', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city)
  VALUES (${quoteSql(signingUnitId)}, ${quoteSql(signingOrg)}, ${quoteSql(signingPropertyId)}, '1', 'APARTMENT', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", "startDate", status, rent)
  VALUES (${quoteSql(signingContractId)}, ${quoteSql(signingOrg)}, ${quoteSql(signingUnitId)}, ${quoteSql(signingContractId)}, CURRENT_DATE, 'APPROVED', 5000);
  INSERT INTO public."ContractParty" ("contractId", "personId", role, "requiredSignature")
  VALUES (${quoteSql(signingContractId)}, ${quoteSql(attachmentOwner.id)}, 'TENANT', true);
  COMMIT;
`);

const { data: signingActor, error: signingActorError } = await admin.from("User")
  .select("id").eq("organizationId", signingOrg).eq("personId", billingPerson.id).single();
assert.ok(!signingActorError && signingActor, "Load signing fixture publisher");
const signingAssetKey = `${signingOrg}/${signingContractId}/${randomUUID()}.pdf`;
const signingAssetHash = createHash("sha256").update(Buffer.from(await fixturePdf.arrayBuffer())).digest("hex");
const { error: signingUploadError } = await admin.storage.from("contract-drafts").upload(signingAssetKey, fixturePdf);
assert.equal(signingUploadError, null, "Store the synthetic signing document");
const { data: signingSource, error: signingSourceError } = await admin.rpc("publish_contract_signing_source", {
  p_organization_id: signingOrg,
  p_contract_id: signingContractId,
  p_actor_user_id: signingActor.id,
  p_assets: [{
    name: "fixture.pdf",
    sha256: signingAssetHash,
    key: signingAssetKey,
  }],
});
assert.ok(!signingSourceError && signingSource?.documentHash, `Publish signing fixture: ${signingSourceError?.code}`);

const signingCodeHash = createHash("sha256").update(randomUUID()).digest("hex");
const signingDestinationHash = createHash("sha256").update(applicantEmail).digest("hex");
const { data: signingChallenge, error: signingChallengeError } = await admin.rpc("create_signing_challenge", {
  p_contract_id: signingContractId,
  p_person_id: attachmentOwner.id,
  p_code_hash: signingCodeHash,
  p_destination_hash: signingDestinationHash,
  p_expires_at: new Date(Date.now() + 300000).toISOString(),
});
assert.ok(!signingChallengeError && signingChallenge?.challengeId, `Issue signing fixture: ${signingChallengeError?.code}`);
const delivery = await admin.rpc("confirm_signing_challenge_delivery", { p_challenge_id: signingChallenge.challengeId });
assert.equal(delivery.error, null);
assert.equal(delivery.data, true);

const confirmSignature = () => applicantClient.rpc("verify_contract_source_signing_challenge", {
  p_challenge_id: signingChallenge.challengeId,
  p_contract_id: signingContractId,
  p_document_hash: signingSource.documentHash,
  p_code_hash: signingCodeHash,
});

// Simulate a client that has no usable first response. The store must remain
// the source of truth for two concurrent retries of that same operation.
const { error: firstSignatureError } = await confirmSignature();
assert.equal(firstSignatureError, null);
const [firstRetry, secondRetry] = await Promise.all([confirmSignature(), confirmSignature()]);
for (const retry of [firstRetry, secondRetry]) {
  assert.equal(retry.error, null);
  assert.equal(retry.data?.ok, true);
  assert.equal(retry.data?.isReplay, true);
}
const storedSignatureId = runFixtureSql(`SELECT id FROM public."ContractSignature"
  WHERE "contractId" = ${quoteSql(signingContractId)} AND "personId" = ${quoteSql(attachmentOwner.id)}`);
assert.ok(storedSignatureId, "The signing operation has a durable signature");
assert.equal(firstRetry.data.signatureId, storedSignatureId);
assert.equal(secondRetry.data.signatureId, storedSignatureId);
console.log("Signing replay E2E passed: concurrent authenticated retries recover one persisted signature");

// Represent a historical cancellation with the signature evidence left intact.
assert.equal(runFixtureSql(`
  BEGIN;
  UPDATE public."SigningSession" SET status = 'CANCELLED'
    WHERE "contractVersionId" = ${quoteSql(signingSource.versionId)} RETURNING status;
  UPDATE public."Contract" SET status = 'RESCINDED' WHERE id = ${quoteSql(signingContractId)} RETURNING status;
  COMMIT;
`), "CANCELLED\nRESCINDED");
const historicalSource = await applicantClient.rpc("current_contract_signing_source", { p_contract_id: signingContractId });
assert.equal(historicalSource.error, null);
assert.equal(historicalSource.data?.versionId, signingSource.versionId);
assert.equal(historicalSource.data.canSign, false);
const signedAssetRoute = `/mina-sidor/avtal/${signingContractId}/signeringsunderlag/${signingSource.versionId}/0`;
const historicalDownload = await request(signedAssetRoute, applicant);
assert.equal(historicalDownload.status, 200, "The signer can download their preserved signing source");
assert.match(historicalDownload.headers.get("cache-control") ?? "", /private, no-store/i);
assert.equal(createHash("sha256").update(Buffer.from(await historicalDownload.arrayBuffer())).digest("hex"), signingAssetHash);
const otherDownload = await request(signedAssetRoute, otherApplicant);
assert.equal(otherDownload.status, 404, "The signing source stays private to the contract party");
await otherDownload.body?.cancel();
console.log("Signing history E2E passed: preserved private PDF after cancellation, with signing disabled");

const importSystem = `ci-${randomUUID()}`;
const primaryCustomer = randomUUID();
const differentCustomer = randomUUID();
const { error: customerRefError } = await admin.from("ExternalReference").insert([
  { organizationId: signingOrg, externalSystem: importSystem, entityType: "customer", externalId: primaryCustomer, personId: attachmentOwner.id },
  { organizationId: signingOrg, externalSystem: importSystem, entityType: "customer", externalId: differentCustomer, personId: billingPerson.id },
]);
assert.equal(customerRefError, null);

assert.equal(runFixtureSql(`UPDATE public."Contract" SET "invoiceReference" = "contractNumber"
  WHERE id = ${quoteSql(signingContractId)} RETURNING id`), signingContractId);

function importInvoiceFields(overrides = {}) {
  const externalId = randomUUID();
  return {
    external_system: importSystem,
    external_id: externalId,
    invoice_number: externalId,
    external_customer_id: primaryCustomer,
    invoice_date: "2026-01-01",
    due_date: "2026-02-01",
    total_amount: 100,
    currency: "SEK",
    status: "sent",
    ...overrides,
  };
}

async function pushInvoices(invoices, expectedStatus, expectedResults) {
  const response = await fetch(app + "/api/v1/invoices/sync", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ invoices }),
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json();
  assert.equal(response.status, expectedStatus, JSON.stringify(payload));
  assert.deepEqual(payload.data.results.map(row => row.result), expectedResults);
}

const sourceImport = importInvoiceFields({ reference: signingContractId });
await pushInvoices([sourceImport], 200, ["created"]);
const linkedInvoice = (await readInvoiceApi(`/api/v1/invoices?person_id=${attachmentOwner.id}`))
  .find(invoice => invoice.invoice_number === sourceImport.invoice_number);
assert.equal(linkedInvoice?.contract_id, signingContractId);
assert.equal(runFixtureSql(`SELECT "unitId" FROM public."Invoice"
  WHERE id = ${quoteSql(linkedInvoice.id)}`), signingUnitId);

const otherContractId = randomUUID();
runFixtureSql(`
  BEGIN;
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", "startDate", rent)
  VALUES (${quoteSql(otherContractId)}, ${quoteSql(signingOrg)}, ${quoteSql(signingUnitId)},
    ${quoteSql(otherContractId)}, CURRENT_DATE, 5000);
  UPDATE public."Contract" SET "invoiceReference" = ${quoteSql(otherContractId)}
  WHERE id = ${quoteSql(signingContractId)};
  COMMIT;
`);
const ambiguousImport = importInvoiceFields({ reference: otherContractId });
const otherPartyImport = importInvoiceFields({ reference: signingContractId, external_customer_id: differentCustomer });
const creditFields = { is_credit_note: true, credits_external_invoice_id: sourceImport.external_id, total_amount: -100 };
const creditImport = importInvoiceFields(creditFields);
const wrongCustomerCredit = importInvoiceFields({ ...creditFields, external_customer_id: differentCustomer });
const wrongCurrencyCredit = importInvoiceFields({ ...creditFields, currency: "EUR" });
const missingOriginCredit = importInvoiceFields({ ...creditFields, credits_external_invoice_id: randomUUID() });
const rejectedInvoices = [ambiguousImport, otherPartyImport, wrongCustomerCredit, wrongCurrencyCredit, missingOriginCredit];
await pushInvoices([...rejectedInvoices, creditImport], 207, ["review", "review", "review", "review", "review", "created"]);

const visibleImportRows = await readInvoiceApi(`/api/v1/invoices?person_id=${attachmentOwner.id}`);
const linkedCredit = visibleImportRows.find(invoice => invoice.invoice_number === creditImport.invoice_number);
assert.equal(linkedCredit?.credits_invoice_id, linkedInvoice.id);
assert.equal(runFixtureSql(`SELECT count(*) FROM public."Invoice"
  WHERE "invoiceNumber" IN (${rejectedInvoices.map(invoice => quoteSql(invoice.invoice_number)).join(", ")})`), "0");
console.log("Invoice import E2E passed: exact contract and unit, credit origin, and ambiguous or mismatched rows in review");

const zeroListingId = randomUUID();
runFixtureSql(`
  BEGIN;
  UPDATE public."Contract" SET deposit = 0 WHERE id = ${quoteSql(signingContractId)};
  UPDATE public."Unit" SET rent = 0, price = NULL WHERE id = ${quoteSql(signingUnitId)};
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, rent, price)
  VALUES (${quoteSql(zeroListingId)}, ${quoteSql(signingOrg)}, ${quoteSql(signingUnitId)}, 'Zero CI',
    ${quoteSql(zeroListingId)}, 'Disposable fixture', 'RENTAL', 0, NULL);
  COMMIT;
`);
const zeroContracts = await readInvoiceApi(`/api/v1/contracts?unit_id=${signingUnitId}`);
assert.equal(zeroContracts.find(row => row.id === signingContractId)?.deposit, 0);
const zeroUnits = await readInvoiceApi(`/api/v1/units?property_id=${signingPropertyId}`);
assert.equal(zeroUnits.find(row => row.id === signingUnitId)?.rent, 0);
assert.equal(zeroUnits.find(row => row.id === signingUnitId)?.price, null);
const zeroListings = await readInvoiceApi("/api/v1/listings");
assert.equal(zeroListings.find(row => row.id === zeroListingId)?.rent, 0);
assert.equal(zeroListings.find(row => row.id === zeroListingId)?.price, null);
console.log("API zero values E2E passed: zero and null remain distinct in contracts, units and listings");

const syncConnectionId = randomUUID();
const emailFixturePrefix = `fad-${randomUUID()}-`;
runFixtureSql(`
  BEGIN;
  INSERT INTO public."IntegrationConnection" (id, "organizationId", provider, name)
  VALUES (${quoteSql(syncConnectionId)}, ${quoteSql(signingOrg)}, 'ci-fad', 'Disposable synchronization');
  INSERT INTO public."Person" ("organizationId", "firstName", "lastName", email)
  VALUES (${quoteSql(signingOrg)}, 'Literal', 'CI', ${quoteSql(emailFixturePrefix + "Xperson@example.invalid")});
  COMMIT;
`);
execFileSync("npm", ["exec", "--", "vitest", "run", "scripts/fad-backend-acceptance.test.ts", "scripts/fad-import-acceptance.test.ts", "scripts/fad-sync-recovery.test.ts"], {
  stdio: "inherit",
  timeout: 240000,
  env: {
    ...process.env,
    FAD_FIXTURE_ORG: signingOrg,
    FAD_FIXTURE_CONNECTION: syncConnectionId,
    FAD_FIXTURE_EMAIL_PREFIX: emailFixturePrefix,
    FAD_FIXTURE_OWNER_EMAIL: ownerEmail,
  },
});

const rebookingOrder = randomUUID();
const rebookingSupplier = randomUUID();
const oldBooking = "2098-02-01T12:00:00";
const proposedBookings = ["2098-02-02T12:00:00", "2098-02-03T12:00:00"];
runFixtureSql(`
  BEGIN;
  INSERT INTO public."Supplier" (id, "organizationId", name)
  VALUES (${quoteSql(rebookingSupplier)}, ${quoteSql(signingOrg)}, 'CI booking supplier');
  INSERT INTO public."WorkOrder" (id, "organizationId", "requestId", "supplierId", "orderNumber",
    status, title, description, "scheduledAt")
  VALUES (${quoteSql(rebookingOrder)}, ${quoteSql(signingOrg)}, ${quoteSql(maintenanceId)},
    ${quoteSql(rebookingSupplier)}, 2100000000, 'BOOKED', 'CI booking', 'CI booking', ${quoteSql(oldBooking)});
  COMMIT;
`);
const rebookingResults = await Promise.all(proposedBookings.map((scheduledAt, index) => admin.rpc("rebook_work_order", {
  p_organization_id: signingOrg,
  p_work_order_id: rebookingOrder,
  p_actor_user_id: signingActor.id,
  p_supplier_id: index === 0 ? null : rebookingSupplier,
  p_expected_scheduled_at: oldBooking,
  p_scheduled_at: scheduledAt,
})));
const winner = rebookingResults.findIndex(result => result.error === null);
assert.notEqual(winner, -1, "One rebooking must succeed");
assert.equal(rebookingResults[1 - winner].error?.message, "optimistic_lock_conflict");
assert.equal(runFixtureSql(`SELECT to_char("scheduledAt", 'YYYY-MM-DD"T"HH24:MI:SS')
  FROM public."WorkOrder" WHERE id = ${quoteSql(rebookingOrder)}`), proposedBookings[winner]);
console.log("Work order rebooking E2E passed: one accepted change and one stale booking conflict");


// FAD-201: actual HTTP → authentication → atomic quota → optional telemetry →
// repository reads, against this file's already guarded disposable database.
// The freshness target is 60 seconds during successful, admitted traffic.
async function verifyApiTelemetry() {
  const schema = `fad201_${randomUUID().replaceAll("-", "")}`;
  const trigger = `${schema}_usage`;
  const fixtureIds = [];
  const measurements = [];
  const execAsync = promisify(execFile);
  const fixtureSqlAsync = async sql => (await execAsync("docker", [
    "exec", `supabase_db_${projectId}`, "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1", "-c", sql,
  ], { encoding: "utf8", timeout: 10000 })).stdout.trim();

  runFixtureSql("CREATE EXTENSION IF NOT EXISTS pg_stat_statements WITH SCHEMA extensions");
  const statisticsSchema = runFixtureSql("SELECT extnamespace::regnamespace::text FROM pg_extension WHERE extname = 'pg_stat_statements'");
  assert.match(statisticsSchema, /^[a-z_][a-z0-9_]*$/, "Resolve the installed statement statistics extension");
  runFixtureSql(`
    CREATE SCHEMA ${schema};
    REVOKE ALL ON SCHEMA ${schema} FROM PUBLIC;
    CREATE TABLE ${schema}.usage (id text PRIMARY KEY, writes integer NOT NULL DEFAULT 0, fail boolean NOT NULL DEFAULT false);
    CREATE FUNCTION ${schema}.count_usage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      IF NEW."lastUsedAt" IS DISTINCT FROM OLD."lastUsedAt" THEN
        IF (SELECT fail FROM ${schema}.usage WHERE id = NEW.id) THEN
          RAISE EXCEPTION 'fad201_injected_telemetry_error' USING ERRCODE = '57014';
        END IF;
        UPDATE ${schema}.usage SET writes = writes + 1 WHERE id = NEW.id;
      END IF;
      RETURN NEW;
    END;
    $$;
    REVOKE ALL ON FUNCTION ${schema}.count_usage() FROM PUBLIC, anon, authenticated, service_role;
    CREATE TRIGGER ${trigger} AFTER UPDATE OF "lastUsedAt" ON public."ApiKey"
      FOR EACH ROW EXECUTE FUNCTION ${schema}.count_usage();
  `);

  function statementCounts() {
    // These are measured logical database statements from the actual service
    // role, excluding the postgres fixture/observer and PostgREST SET/COMMIT.
    return JSON.parse(runFixtureSql(`
      WITH measured AS (
        SELECT query, calls FROM ${statisticsSchema}.pg_stat_statements
        WHERE toplevel AND dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND userid IN (SELECT oid FROM pg_roles WHERE rolname IN ('service_role', 'authenticator'))
      )
      SELECT json_build_object(
        'keyReads', COALESCE(sum(calls) FILTER (WHERE query LIKE '%"ApiKey"%' AND query NOT LIKE '%UPDATE %'), 0),
        'keyUpdateAttempts', COALESCE(sum(calls) FILTER (WHERE query LIKE '%"ApiKey"%' AND query LIKE '%UPDATE %'), 0),
        'quotaCalls', COALESCE(sum(calls) FILTER (WHERE query LIKE '%consume_rate_limit%'), 0)
      ) FROM measured
    `));
  }

  async function createMeasuredKey() {
    const credential = randomUUID();
    const id = randomUUID();
    const { error } = await admin.from("ApiKey").insert({
      id, organizationId: signingOrg, name: "CI usage telemetry",
      keyPrefix: credential.slice(0, 8), keyHash: createHash("sha256").update(credential).digest("hex"),
      scopes: ["units:read"],
    });
    assert.equal(error, null, "Create a disposable telemetry key");
    fixtureIds.push(id);
    runFixtureSql(`INSERT INTO ${schema}.usage (id) VALUES (${quoteSql(id)})`);
    return { id, credential };
  }

  async function callUnits(credential) {
    const started = performance.now();
    const response = await fetch(app + "/api/v1/units?per_page=1", {
      headers: { Authorization: `Bearer ${credential}` },
      signal: AbortSignal.timeout(20000),
    });
    const payload = await response.json();
    if (response.status === 200) assert.ok(Array.isArray(payload.data), "The admitted request executes its repository read");
    return { status: response.status, code: payload.error?.code, milliseconds: performance.now() - started };
  }

  async function measure(label, concurrency, keys, requestCount) {
    const before = statementCounts();
    const latencies = [];
    const statuses = [];
    let observing = true;
    let observerError;
    let lockSamples = 0;
    let peakLockWaiters = 0;
    let sampledLockBackendMs = 0;
    let lastSample = performance.now();
    const observer = (async () => {
      try {
        while (observing) {
          const waiting = Number(await fixtureSqlAsync(`SELECT count(*) FROM pg_stat_activity
            WHERE backend_type = 'client backend' AND wait_event_type = 'Lock'
              AND (query LIKE '%"ApiKey"%' OR query LIKE '%consume_rate_limit%')`));
          const sampledAt = performance.now();
          sampledLockBackendMs += waiting * (sampledAt - lastSample);
          lastSample = sampledAt;
          peakLockWaiters = Math.max(peakLockWaiters, waiting);
          lockSamples += 1;
          if (observing) await delay(25);
        }
      } catch (error) { observerError = error; }
    })();
    const started = performance.now();
    try {
      await Promise.all(Array.from({ length: concurrency }, async (_, client) => {
        for (let index = client; index < requestCount; index += concurrency) {
          const result = await callUnits(keys[client % keys.length].credential);
          latencies.push(result.milliseconds);
          statuses.push(result.status);
        }
      }));
    } finally {
      observing = false;
      await observer;
    }
    assert.equal(observerError, undefined, "Collect actual PostgreSQL lock-wait samples");
    assert.ok(lockSamples > 0, "Collect at least one lock-wait observation");
    const elapsedMs = performance.now() - started;
    const after = statementCounts();
    const database = Object.fromEntries(Object.keys(before).map(name => [name, after[name] - before[name]]));
    assert.equal(database.keyReads, requestCount, "Every request independently verifies its current key");
    assert.equal(database.quotaCalls, requestCount, "Every valid key consumes the shared atomic quota");
    const writes = JSON.parse(runFixtureSql(`SELECT json_agg(writes ORDER BY id) FROM ${schema}.usage
      WHERE id IN (${keys.map(key => quoteSql(key.id)).join(",")})`));
    latencies.sort((a, b) => a - b);
    measurements.push({
      label, clients: concurrency, keys: keys.length, requests: requestCount,
      admitted: statuses.filter(status => status === 200).length,
      limited: statuses.filter(status => status === 429).length,
      elapsedMs: Math.round(elapsedMs), p95Ms: Math.round(latencies[Math.ceil(latencies.length * 0.95) - 1] * 100) / 100,
      database, actualKeyWrites: writes.reduce((sum, count) => sum + count, 0),
      maximumWritesPerKey: Math.max(...writes), freshnessTargetMs: 60000,
      lockSamples, peakLockWaiters, sampledLockBackendMs: Math.round(sampledLockBackendMs),
    });
    return { statuses, database, writes, elapsedMs };
  }

  try {
    for (const concurrency of [1, 5, 20]) {
      for (const mode of ["same-key", "different-keys"]) {
        const keys = [];
        for (let index = 0; index < (mode === "same-key" ? 1 : concurrency); index++) keys.push(await createMeasuredKey());
        const ids = keys.map(key => quoteSql(key.id)).join(",");
        const accepted = await measure(`${mode}:valid`, concurrency, keys, 100);
        assert.ok(accepted.statuses.every(status => status === 200), "Valid traffic stays admitted");
        // Report actual elapsed time; this is a write-frequency bound, not an
        // invented production latency SLO. A slow runner may span two windows.
        const writeBound = Math.floor(accepted.elapsedMs / 60000) + 1;
        assert.ok(accepted.writes.every(writes => writes >= 1 && writes <= writeBound), "Usage writes stay bounded per key and freshness interval");
        assert.ok(accepted.database.keyUpdateAttempts < 100, "Repeated traffic avoids per-request telemetry round trips");

        // Put every disposable key exactly two requests below its shared quota.
        // Stale telemetry ensures rejection cannot be masked by the fast path.
        runFixtureSql(`
          UPDATE public."RateLimitBucket" SET "requestCount" = 298, "bucketStartedAt" = clock_timestamp()
            WHERE scope = 'api_key' AND subject IN (${ids});
          UPDATE public."ApiKey" SET "lastUsedAt" = clock_timestamp() - interval '2 minutes' WHERE id IN (${ids});
          UPDATE ${schema}.usage SET writes = 0 WHERE id IN (${ids});
        `);
        const limited = await measure(`${mode}:quota-boundary`, concurrency, keys, concurrency * 5);
        assert.equal(limited.statuses.filter(status => status === 200).length, keys.length * 2, "Exactly the remaining two requests per key are admitted");
        assert.equal(limited.statuses.filter(status => status === 429).length, concurrency * 5 - keys.length * 2);
        assert.deepEqual(limited.writes, Array(keys.length).fill(1), "Only the admitted requests refresh telemetry, once per key");

        runFixtureSql(`
          UPDATE public."ApiKey" SET "lastUsedAt" = clock_timestamp() - interval '2 minutes' WHERE id IN (${ids});
          UPDATE ${schema}.usage SET writes = 0 WHERE id IN (${ids});
        `);
        const rejected = await measure(`${mode}:quota-exhausted`, concurrency, keys, concurrency);
        assert.ok(rejected.statuses.every(status => status === 429));
        assert.equal(rejected.database.keyUpdateAttempts, 0, "Rejected requests issue no telemetry UPDATE statement");
        assert.deepEqual(rejected.writes, Array(keys.length).fill(0));
      }
    }

    const recoverable = await createMeasuredKey();
    const id = quoteSql(recoverable.id);
    const initial = await callUnits(recoverable.credential);
    assert.equal(initial.status, 200);
    runFixtureSql(`
      UPDATE public."ApiKey" SET "lastUsedAt" = clock_timestamp() - interval '2 minutes' WHERE id = ${id};
      UPDATE ${schema}.usage SET fail = true, writes = 0 WHERE id = ${id};
    `);
    const staleTimestamp = runFixtureSql(`SELECT "lastUsedAt" FROM public."ApiKey" WHERE id = ${id}`);
    assert.equal((await callUnits(recoverable.credential)).status, 200, "A real telemetry database error must not fail the authenticated domain read");
    assert.equal(runFixtureSql(`SELECT "lastUsedAt" FROM public."ApiKey" WHERE id = ${id}`), staleTimestamp, "The failing telemetry transaction did not commit");
    assert.equal(runFixtureSql(`SELECT writes FROM ${schema}.usage WHERE id = ${id}`), "0");
    runFixtureSql(`UPDATE ${schema}.usage SET fail = false WHERE id = ${id}`);
    assert.equal((await callUnits(recoverable.credential)).status, 200);
    assert.equal(runFixtureSql(`SELECT "lastUsedAt" > clock_timestamp() - interval '60 seconds' FROM public."ApiKey" WHERE id = ${id}`), "t", "The next successful request recovers freshness");

    runFixtureSql(`UPDATE public."ApiKey" SET "revokedAt" = clock_timestamp() WHERE id = ${id}`);
    const revoked = await callUnits(recoverable.credential);
    assert.equal(revoked.status, 401);
    assert.equal(revoked.code, "invalid_api_key", "Revocation is enforced on the very next request");
    runFixtureSql(`UPDATE public."ApiKey" SET "revokedAt" = NULL, "expiresAt" = clock_timestamp() - interval '1 second' WHERE id = ${id}`);
    const expired = await callUnits(recoverable.credential);
    assert.equal(expired.status, 401);
    assert.equal(expired.code, "expired_api_key");
    console.log("FAD201 API telemetry measurements " + JSON.stringify(measurements));
    console.log("FAD201 API telemetry E2E passed: 1/5/20 clients, same/different keys, bounded writes, strict quota, revocation/expiry, injected failure and recovery");
  } finally {
    // Remove every observer/fault injection object even when a scenario fails.
    runFixtureSql(`
      DROP TRIGGER ${trigger} ON public."ApiKey";
      DROP SCHEMA ${schema} CASCADE;
      DELETE FROM public."RateLimitBucket" WHERE scope = 'api_key' AND subject IN (${fixtureIds.map(quoteSql).join(",") || "NULL"});
      DELETE FROM public."ApiKey" WHERE id IN (${fixtureIds.map(quoteSql).join(",") || "NULL"});
    `);
  }
}

await verifyApiTelemetry();
await verifySigningPackage({ admin, app, organizationId: signingOrg, tenant: attachmentOwner.id,
  tenantCookies: applicant, publisherUserId: signingActor.id, createAccount, request, runFixtureSql, quoteSql });
await verifyListingMediaRuntime({ app, admin, runFixtureSql });

await verifyImportBrowser({ app, admin, createAccount, runFixtureSql });
if (process.env.FADDEBO_CONTACT_IMPORT_ENABLED === "true") await verifyContacts({ app, admin, createAccount });
await verifySavedStateBrowser({ app, admin, createAccount, runFixtureSql });
await verifyRentalOccupancyBrowser({ app, admin, createAccount, runFixtureSql });
await verifyInternalTransferBrowser({ app, admin, createAccount, runFixtureSql });

await verifyInvitationRecovery({ app, admin, createAccount, runFixtureSql, serviceKey });
await verifyOperationalRecovery({ app, admin, createAccount, runFixtureSql });
await verifyMoveOutBrowser({ app, admin, createAccount, runFixtureSql });

// This script requires loopback services. Only the new disposable profile
// below changes role. Full navigations must reflect the current assignment.
async function verifyRoleWorkspaces() {
  const account = await createAccount("WorkspaceFixture");
  const email = quoteSql(account.email);
  const userId = quoteSql(runFixtureSql(`SELECT id FROM public."User" WHERE email=${email}`));
  assert.equal(runFixtureSql(`SELECT count(*) FROM public."UserRole" WHERE "userId"=${userId}`), "0");
  const editors = ["superadmin", "org-admin", "property-owner", "property-manager", "leasing-agent", "sales-manager"];
  const others = ["customer-service", "caretaker", "finance", "facility-worker", "inspector", "report-viewer", "contractor"];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(app + "/logga-in");
    const submit = page.getByRole("button", { name: "Logga in", exact: true });
    const form = page.locator("form").filter({ has: submit });
    await form.getByLabel("E-postadress", { exact: true }).fill(account.email);
    await form.getByLabel("Lösenord", { exact: true }).fill(account.password);
    await submit.click();
    await page.waitForURL(url => url.pathname.startsWith("/mina-sidor"));
    for (const slug of [...editors, ...others]) {
      const assignment = runFixtureSql(`INSERT INTO public."UserRole" ("userId","roleId")
        SELECT ${userId},id FROM public."Role" WHERE slug=${quoteSql(slug)} AND "organizationId" IS NULL RETURNING id`);
      assert.ok(assignment, slug);
      try {
        const contractor = slug === "contractor";
        if (contractor) {
          runFixtureSql(`WITH fixture AS (
            INSERT INTO public."Supplier" ("organizationId",name)
            SELECT "organizationId",'Workspace fixture' FROM public."User" WHERE id=${userId} RETURNING id
          ) UPDATE public."User" SET "supplierId"=fixture.id FROM fixture WHERE "User".id=${userId}`);
        }
        await page.goto(app + (contractor ? "/entreprenor" : "/admin"));
        await page.getByRole("heading", { name: contractor ? "Mina arbetsorder" : "Översikt", exact: true }).first().waitFor();
        const canRead = editors.includes(slug) || slug === "customer-service";
        const links = page.locator('a[href="/admin/annonser"]');
        assert.equal(await links.count() > 0, canRead, slug + " listing navigation");
        if (canRead) {
          await page.goto(app + "/admin/annonser");
          await page.getByRole("searchbox", { name: "Sök annons", exact: true }).waitFor();
          assert.equal(await page.getByRole("link", { name: "Ny annons", exact: true }).count(), editors.includes(slug) ? 1 : 0, slug);
        }
        if (slug === "sales-manager" || slug === "leasing-agent") {
          const menu = page.getByRole("navigation", { name: "Adminmeny", exact: true });
          const applications = menu.locator('a[href="/admin/ansokningar"]');
          assert.equal(await applications.count(), slug === "leasing-agent" ? 1 : 0, slug + " applications");
          await menu.getByRole("link", { name: "Visningar", exact: true }).click();
          await page.getByRole("heading", { name: "Visningar och deltagare", exact: true }).waitFor();
          const handoff = page.getByRole("heading", { name: "Lämna över till en uthyrare", exact: true });
          assert.equal(await handoff.count(), slug === "sales-manager" ? 1 : 0, slug + " offer handoff");
          if (slug === "leasing-agent") {
            await applications.click();
            await page.getByRole("heading", { name: "Ansökningar", exact: true }).waitFor();
          }
        }
        console.log("Role workspace passed", slug);
      } finally {
        runFixtureSql(`DELETE FROM public."UserRole" WHERE id=${quoteSql(assignment)} AND "userId"=${userId}`);
      }
    }
  } finally {
    await browser.close();
  }
}
await verifyRoleWorkspaces();
