import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

export async function verifyGuestMaintenanceAdmin({ app, admin, createAccount, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const actor = await createAccount("GestGuestMaintenance", true);
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const guestPage = await browser.newPage({ locale: "sv-SE" });
    const staffContext = await browser.newContext({ locale: "sv-SE" });
    await staffContext.addCookies([...actor.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: origin.origin })));
    const staffPage = await staffContext.newPage();
    const tag = "FV021-" + randomUUID();
    const email = "guest-" + randomUUID() + "@example.invalid";
    const street = "Testgatan " + tag;
    await guestPage.goto(app + "/felanmalan", { waitUntil: "networkidle" });
    await guestPage.getByLabel("Namn *", { exact: true }).fill("Syntetisk anmälare");
    await guestPage.getByLabel("E-post *", { exact: true }).fill(email);
    await guestPage.getByLabel("Telefonnummer *", { exact: true }).fill("0701234567");
    await guestPage.getByLabel("Gatuadress *", { exact: true }).fill(street);
    await guestPage.getByLabel("Ort *", { exact: true }).fill("Teststad");
    await guestPage.getByLabel("Lägenhets- eller objektnummer *", { exact: true }).fill("1001");
    await guestPage.getByRole("radio", { name: "Nej", exact: true }).check();
    await guestPage.getByLabel("Beskriv vad som är fel *", { exact: true }).fill("Syntetiskt underlag för förvaltningens gästärende.");
    await guestPage.getByRole("button", { name: "Skicka felanmälan", exact: true }).click();
    await guestPage.getByRole("heading", { name: "Din felanmälan är registrerad.", exact: true }).waitFor();
    const { data: intake, error } = await admin.from("PublicIntake").select("maintenanceRequestId,organizationId,brandId,needsLinking")
      .eq("email", email).eq("kind", "maintenance").single();
    assert.equal(error, null);
    assert.ok(intake.needsLinking);
    const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
    const id = index => tag + "-" + String(index).padStart(2, "0");
    const properties = Array.from({ length: 21 }, (_, index) =>
      [id(index + 1), intake.organizationId, intake.brandId, "Testfastighet " + String(index + 1).padStart(2, "0"), street, "Teststad"]
        .map(quote).join(","));
    const targetProperty = id(21);
    const unit = targetProperty + "-unit";
    runFixtureSql(
      'INSERT INTO public."Property"(id,"organizationId","brandId",name,address,city) VALUES (' + properties.join("),(") + ");" +
      'INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city) VALUES (' +
      [unit, intake.organizationId, targetProperty, "1001-" + tag, "APARTMENT", street, "Teststad"].map(quote).join(",") + ");"
    );

    const detailRoute = "/admin/felanmalan";
    const path = app + detailRoute + "?arende=" + intake.maintenanceRequestId;
    const detailResponse = await staffPage.goto(path, { waitUntil: "networkidle" });
    assert.equal(new URL(staffPage.url()).pathname, detailRoute, "Owner navigation reached a different route");
    assert.equal(detailResponse?.status(), 200, "Guest maintenance detail HTTP status");
    const detailHeading = staffPage.getByRole("heading", { name: "Ärendedetaljer", exact: true });
    const failureHeading = staffPage.getByRole("heading", { name: /^(Sidan kunde inte hämtas|Behörigheten kunde inte verifieras)$/ });
    await detailHeading.or(failureHeading).first().waitFor();
    assert.equal(await failureHeading.count(), 0, "Owner detail returned an application error");
    assert.equal(await staffPage.locator(`[id="maintenance-case-${intake.maintenanceRequestId}"]`).count(), 1, "The saved guest case was missing from owner detail");
    const unitSelect = staffPage.getByLabel("Rätt lägenhet eller lokal", { exact: true });
    assert.equal(await unitSelect.count(), 0, "No catalogue or unit selector before choosing a property");
    await staffPage.getByRole("button", { name: "Sök fastighet", exact: true }).click();
    const pages = staffPage.getByRole("navigation", { name: "Sidor med fastigheter" });
    await pages.getByText("Sida 1", { exact: true }).waitFor();
    assert.equal(await staffPage.getByRole("button", { name: /Testfastighet \d{2} · Testgatan/ }).count(), 20);
    await pages.getByRole("button", { name: "Nästa", exact: true }).click();
    await pages.getByText("Sida 2", { exact: true }).waitFor();
    await staffPage.getByRole("button", { name: /Testfastighet 21 · Testgatan/ }).click();
    await unitSelect.locator(`option[value="${unit}"]`).waitFor({ state: "attached" });
    assert.equal(await unitSelect.locator("option").count(), 2);
    await unitSelect.selectOption(unit);
    await staffPage.getByRole("checkbox", { name: /bekräftar att vald plats är rätt/ }).check();
    await staffPage.getByRole("button", { name: "Spara koppling", exact: true }).click();
    await staffPage.getByText("Ärendets koppling är sparad.", { exact: true }).waitFor();
    const request = await admin.from("MaintenanceRequest").select("propertyId,unitId").eq("id", intake.maintenanceRequestId).single();
    assert.equal(request.error, null);
    assert.deepEqual(request.data, { propertyId: targetProperty, unitId: unit });

    const reply = "Förvaltningens svar " + tag;
    await staffPage.getByLabel("Svar till anmälaren", { exact: true }).fill(reply);
    await staffPage.getByRole("button", { name: "Köa svar via e-post", exact: true }).click();
    await staffPage.getByText("Svaret är sparat och väntar på att skickas via e-post.", { exact: true }).waitFor();
    await staffPage.getByRole("listitem").filter({ hasText: reply }).getByText("E-post · I kö", { exact: true }).waitFor();
    const stored = await admin.from("MaintenanceComment").select("id,isInternal").eq("requestId", intake.maintenanceRequestId).eq("body", reply).single();
    assert.equal(stored.error, null);
    assert.equal(stored.data.isInternal, false);
    const queued = await admin.from("OutboxEvent").select("status,recipient").eq("aggregateId", stored.data.id)
      .eq("eventType", "maintenance.mail.guest_reply").single();
    assert.equal(queued.error, null);
    assert.deepEqual(queued.data, { status: "PENDING", recipient: email });
    console.log("FV-GR-021/022 guest case browser: paged search, selected-property units, recorded confirmation and queued reply.");
  } finally {
    await browser.close();
  }
}
