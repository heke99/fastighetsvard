import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { chromium } from "playwright";

const hash = input => createHash("sha256").update(input).digest("hex");
const quote = input => "'" + String(input).replaceAll("'", "''") + "'";

export async function verifyInvitationRecovery({ app, admin, createAccount, runFixtureSql, serviceKey }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const owner = await createAccount("InvitationRecovery", true);
  const organizationId = runFixtureSql(`SELECT "organizationId" FROM public."User" WHERE email=${quote(owner.email)}`);
  assert.ok(organizationId);
  const personId = randomUUID();
  const email = `invitation-recovery-${personId}@example.invalid`;
  const password = `Aa1!${randomUUID()}`;
  runFixtureSql(`INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
    VALUES(${[personId, organizationId, "Synthetic", "Invitation", email].map(quote).join(",")});
    INSERT INTO public."PersonRole"("personId",role) VALUES(${quote(personId)},'TENANT');`);
  const oldToken = randomUUID();
  const old = await admin.rpc("create_person_invitation", {
    p_organization_id: organizationId, p_person_id: personId, p_token_hash: hash(oldToken),
    p_expires_at: new Date(Date.now() + 86400000).toISOString(),
  });
  assert.equal(old.error, null);

  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const staff = await browser.newContext();
    await staff.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: origin.origin })));
    const adminPage = await staff.newPage();
    await adminPage.goto(`${app}/admin/hyresgaster/${personId}`, { waitUntil: "networkidle" });
    await adminPage.getByRole("button", { name: "Skicka ny inbjudan", exact: true }).click();
    await adminPage.getByRole("status").filter({ hasText: "aktiveringslänken är giltig" }).waitFor();
    const receipt = JSON.parse(runFixtureSql(`SELECT jsonb_build_object('id',id,'invite',"invitationId") FROM public."InvitationDelivery"
      WHERE "personId"=${quote(personId)} AND "invitationId" IS NOT NULL`));
    const token = createHmac("sha256", serviceKey).update(JSON.stringify(["tenant-invitation-delivery", receipt.id])).digest("hex");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."Invitation" WHERE id=${quote(old.data.id)} AND "revokedAt" IS NOT NULL`), "1");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."Invitation" WHERE id=${quote(receipt.invite)}
      AND "tokenHash"=${quote(hash(token))} AND "revokedAt" IS NULL`), "1");
    // K48. A succeeded. Lose B before dispatch, then prove a retry still uses B
    // without actually replacing the active link or sending another message.
    const operation = adminPage.locator('#konto input[name="operationId"]');
    const next = await operation.inputValue();
    assert.notEqual(next, receipt.id);
    await adminPage.route(`**/admin/hyresgaster/${personId}`, route =>
      route.request().method() === "POST" ? route.abort("failed") : route.continue());
    await adminPage.getByRole("button", { name: "Skicka ny inbjudan", exact: true }).click();
    await adminPage.locator("#konto").getByRole("alert").waitFor();
    assert.equal(await operation.inputValue(),next);
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."InvitationDelivery" WHERE "personId"=${quote(personId)}`), "1");
    await staff.close();

    // Recreate the persistent boundary after a successful GoTrue creation
    // whose response the calling application never observed.
    const created = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      app_metadata: { faddebo_invitation_id: receipt.invite, faddebo_invitation_person_id: personId, faddebo_invitation_org_id: organizationId },
      user_metadata: { claim_mode: "invitation", invitation_id: receipt.invite, first_name: "Synthetic", last_name: "Invitation" },
    });
    assert.equal(created.error, null);
    assert.ok(created.data.user.id);

    const anonymous = await browser.newContext();
    const page = await anonymous.newPage();
    const oldPath = `${app}/aktivera/${oldToken}`;
    const activePath = `${app}/aktivera/${token}`;
    await page.goto(oldPath, { waitUntil: "networkidle" });
    await page.getByRole("alert").filter({ hasText: "Inbjudan är ogiltig" }).waitFor();
    await page.goto(activePath, { waitUntil: "networkidle" });

    const enterPassword = async value => {
      await page.getByLabel("Lösenord (minst 10 tecken)", { exact: true }).fill(value);
      await page.getByLabel("Upprepa lösenord", { exact: true }).fill(value);
      await page.getByRole("button", { name: "Aktivera konto", exact: true }).click();
    };
    await enterPassword(`Wrong!${randomUUID()}`);
    await page.getByRole("alert").filter({ hasText: "Ange samma lösenord" }).waitFor();
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."User" WHERE "personId"=${quote(personId)}`), "0");
    await enterPassword(password);
    await page.waitForURL(url => url.pathname === "/mina-sidor");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."User" WHERE "personId"=${quote(personId)}
      AND "authUserId"=${quote(created.data.user.id)}`), "1");
    await anonymous.close();

    const fresh = await browser.newContext();
    const loginPage = await fresh.newPage();
    await loginPage.goto(activePath, { waitUntil: "networkidle" });
    await loginPage.waitForURL(url => url.pathname === "/logga-in" && url.searchParams.get("aktiverat") === "1");
    await loginPage.getByText("Ditt konto är aktiverat. Logga in med lösenordet du valde.").waitFor();
  } finally {
    await browser.close();
  }
  console.log("Invitation browser E2E passed: committed replacement, denied old link, original-password recovery and completed-link sign-in.");
}
