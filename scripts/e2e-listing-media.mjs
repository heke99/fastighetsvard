import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { chromium } from "playwright";

/** HTTP → live publication rules → private Storage → image transform, local fixtures only. */
export async function verifyListingMediaRuntime({ app, admin, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const prefix = `fad-media-${randomUUID()}`;
  const quote = value => `'${String(value).replaceAll("'", "''")}'`;
  const brand = await admin.from("Brand").select("organizationId").eq("slug", "faddebo").single();
  assert.equal(brand.error, null);
  const organizationId = brand.data.organizationId;
  const unitId = `${prefix}-unit`, mediaId = `${prefix}-image`;
  const storageKey = `${organizationId}/${unitId}/image/${mediaId}.png`;
  const secondMediaId = `${prefix}-second`;
  const secondStorageKey = `${organizationId}/${unitId}/image/${secondMediaId}.png`;
  const pixels = Buffer.alloc(1800 * 1200 * 3);
  let seed = 42;
  for (let i = 0; i < pixels.length; i += 1) { seed = (seed * 1664525 + 1013904223) >>> 0; pixels[i] = seed >>> 24; }
  const image = await sharp(pixels, { raw: { width: 1800, height: 1200, channels: 3 } }).png().toBuffer();
  const bucket = admin.storage.from("listing-media");
  runFixtureSql(`
    INSERT INTO public."Property"(id,"organizationId",name,address,city,"publiclyListed")
      VALUES(${quote(prefix)},${quote(organizationId)},'Media fixture','Testgatan 1','Teststad',true);
    INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
      VALUES(${quote(unitId)},${quote(organizationId)},${quote(prefix)},${quote(prefix)},'APARTMENT','PUBLISHED','Testgatan 1','Teststad',5000);
    INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,status)
      VALUES(${quote(prefix)},${quote(organizationId)},${quote(unitId)},'Media fixture',${quote(prefix)},'Synthetic image acceptance','RENTAL','PUBLISHED');
  `);
  try {
    assert.equal((await bucket.upload(storageKey, image, { contentType: "image/png", upsert: false })).error, null);
    assert.equal((await admin.rpc("append_listing_media", {
      p_organization_id: organizationId, p_unit_id: unitId, p_media_id: mediaId,
      p_kind: "IMAGE", p_storage_key: storageKey,
    })).error, null);
    assert.equal((await bucket.upload(secondStorageKey, image, { contentType: "image/png", upsert: false })).error, null);
    assert.equal((await admin.rpc("append_listing_media", {
      p_organization_id: organizationId, p_unit_id: unitId, p_media_id: secondMediaId,
      p_kind: "IMAGE", p_storage_key: secondStorageKey,
    })).error, null);
    async function read(suffix = "") {
      const started = performance.now();
      const response = await fetch(`${app}/api/media/annons/${mediaId}${suffix}`, { signal: AbortSignal.timeout(20_000) });
      const bytes = Buffer.from(await response.arrayBuffer());
      return { status: response.status, headers: response.headers, bytes, ms: performance.now() - started };
    }
    const original = await read();
    assert.equal(original.status, 200);
    assert.ok(original.bytes.equals(image));
    const mobile = await read("?w=480");
    assert.equal(mobile.status, 200);
    assert.equal(mobile.headers.get("cache-control"), "private, no-store");
    assert.equal(mobile.headers.get("location"), null);
    assert.equal(mobile.headers.get("content-type"), "image/webp");
    assert.equal((await sharp(mobile.bytes).metadata()).width, 480);
    assert.ok(mobile.bytes.length < original.bytes.length / 5);
    const desktop = await read("?w=1280");
    assert.equal((await sharp(desktop.bytes).metadata()).width, 1280);
    const p95 = values => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
    const before = [], after = [];
    for (let i = 0; i < 20; i += 1) {
      before.push((await read()).ms);
      after.push((await read("?w=480")).ms);
    }
    const concurrent = await Promise.all(Array.from({ length: 20 }, () => read("?w=640")));
    assert.ok(concurrent.every(result => result.status === 200));
    console.log("FAD150 local HTTP/Storage measurement " + JSON.stringify({
      samples: 20, originalBytes: original.bytes.length, mobileBytes: mobile.bytes.length,
      originalP95ms: p95(before), mobileWarmP95ms: p95(after), mobileColdMs: mobile.ms,
      desktopBytes: desktop.bytes.length, concurrentClients: 20,
    }));

    const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ["--no-sandbox"] });
    try {
      for (const [width, expectedVariant] of [[375, 480], [1440, 1280]]) {
        const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        assert.equal((await page.goto(`${app}/annons/${prefix}`, { waitUntil: "networkidle" })).status(), 200);
        const displayed = page.locator(`img[src^="/api/media/annons/${mediaId}"]`).first();
        await displayed.waitFor({ state: "visible" });
        await page.waitForFunction(id => Array.from(document.images).some(image => image.src.includes(id) && image.complete && image.naturalWidth > 0), mediaId);
        const selected = await displayed.evaluate(image => image.currentSrc);
        assert.equal(new URL(selected).searchParams.get("w"), String(expectedVariant));
        await page.getByRole("button", { name: /Förstora Media fixture/ }).first().click();
        await page.getByRole("dialog").waitFor({ state: "visible" });
        assert.equal(await page.getByRole("link", { name: "Öppna originalbild (ny flik)" }).getAttribute("href"), `/api/media/annons/${mediaId}`);
        await page.getByRole("button", { name: "Visa nästa bild" }).click();
        assert.equal(await page.getByRole("link", { name: "Öppna originalbild (ny flik)" }).getAttribute("href"), `/api/media/annons/${secondMediaId}`);
        await page.getByRole("button", { name: "Visa föregående bild" }).click();
        assert.equal(await page.getByRole("link", { name: "Öppna originalbild (ny flik)" }).getAttribute("href"), `/api/media/annons/${mediaId}`);
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.deepEqual(errors, []);
        await context.close();
      }
    } finally { await browser.close(); }

    runFixtureSql(`UPDATE public."Listing" SET status='PAUSED' WHERE id=${quote(prefix)};`);
    assert.equal((await read("?w=480")).status, 404, "A cached variant is denied immediately after unpublishing");
    assert.equal((await read()).status, 404, "The original is also denied after unpublishing");
    assert.equal((await read("?w=99999")).status, 400);

    execFileSync("npm", ["exec", "--", "vitest", "run", "scripts/fad-media-runtime.test.ts"], {
      stdio: "inherit", timeout: 90_000,
      env: { ...process.env, FAD_MEDIA_ORG: organizationId, FAD_MEDIA_UNIT: unitId },
    });
    console.log("FAD150/189 runtime passed: responsive bytes, private cache, publication revocation, real commit-response loss and missing-target recovery");
  } finally {
    const files = await bucket.list(`${organizationId}/${unitId}/image`, { limit: 100 });
    if (files.error) throw new Error("Media fixture cleanup could not list files");
    if (files.data.length) assert.equal((await bucket.remove(files.data.map(file => `${organizationId}/${unitId}/image/${file.name}`))).error, null);
    runFixtureSql(`
      DELETE FROM public."UnitMedia" WHERE "unitId"=${quote(unitId)};
      DELETE FROM public."Listing" WHERE id=${quote(prefix)};
      DELETE FROM public."Unit" WHERE id=${quote(unitId)};
      DELETE FROM public."Property" WHERE id=${quote(prefix)};
      DELETE FROM public."ListingMediaDeletion" WHERE "storageKey" LIKE ${quote(`${organizationId}/${unitId}/image/%`)};
    `);
  }
}
