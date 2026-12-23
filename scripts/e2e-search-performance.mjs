import assert from "node:assert/strict";
import { chromium } from "playwright";

// Anonymous GETs only. Run after a production build, with no stored login state.
const base = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", e => errors.push(e.name));
  await page.addInitScript(() => {
    window.footerShifts = [];
    new PerformanceObserver(list => {
      for (const shift of list.getEntries()) {
        if (!shift.hadRecentInput && shift.sources?.some(source => source.node?.closest?.("footer"))) {
          window.footerShifts.push(shift.value);
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const checkFooter = async () => {
    const shifts = await page.evaluate(() => window.footerShifts);
    assert.deepEqual(shifts, [], "Footer moved during initial page load");
  };
  await page.goto(new URL("/", base).href, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelectorAll("picture img").length >= 4 &&
    [...document.querySelectorAll("picture img")].slice(0, 4).every(i => i.complete && i.naturalWidth));
  const images = await page.locator("section").first().locator("picture img").evaluateAll(items =>
    items.map(i => [new URL(i.currentSrc).pathname, i.naturalWidth, i.naturalHeight]));
  assert.equal(images.length, 4);
  for (const [url, width, height] of images) {
    assert.match(url, /^\/_next\/static\/media\/.+-480\.[a-z0-9]+\.webp$/);
    assert.deepEqual([width, height], [480, 720]);
  }

  await checkFooter();
  await page.goto(new URL("/lediga-bostader", base).href, { waitUntil: "networkidle" });
  await checkFooter();
  let documents = 0;
  page.on("request", r => { if (r.resourceType() === "document") documents++; });
  await page.evaluate(() => {
    window.feedback = [];
    let start;
    document.addEventListener("click", () => { start = performance.now(); }, true);
    new MutationObserver(() => {
      if (start && document.querySelector('#listing-results[aria-busy="true"]')) {
        window.feedback.push(Math.round(performance.now() - start));
        start = undefined;
      }
    }).observe(document.body, { attributes: true, attributeFilter: ["aria-busy"], subtree: true });
  });
  const input = page.locator("#q");
  const submit = page.locator("#listing-filters button[type=submit]");
  const clear = page.locator('a[aria-label^="Ta bort filter:"]').first();
  const ready = () => page.locator('#listing-results[aria-busy="false"]').waitFor({ state: "attached" });
  for (let i = 0; i < 10; i++) {
    await input.fill("Vadstena");
    await submit.click();
    await clear.waitFor();
    await ready();
    assert.equal(new URL(page.url()).searchParams.get("q"), "Vadstena");
    const login = await page.getByText("Logga in för att spara sökningen", { exact: true }).getAttribute("href");
    assert.equal(new URL(new URL(login, base).searchParams.get("next"), base).searchParams.get("q"), "Vadstena");
    await clear.click();
    await clear.waitFor({ state: "detached" });
    await ready();
    assert.equal(await input.inputValue(), "");
  }
  assert.equal(documents, 0);
  const feedback = await page.evaluate(() => window.feedback);
  console.log("10 filter cycles, document loads", documents, "busy feedback (ms)", JSON.stringify(feedback));
  assert.equal(feedback.length, 20);
  await page.goBack();
  await clear.waitFor();
  await ready();
  assert.equal(await input.inputValue(), "Vadstena");
  await clear.focus();
  await page.keyboard.press("Enter");
  await clear.waitFor({ state: "detached" });
  await ready();
  await page.waitForFunction(() => document.activeElement?.id === "listing-results");
  await page.evaluate(() => {
    const form = document.getElementById("listing-filters");
    for (const city of ["Vadstena", "Boxholm"]) {
      document.getElementById("q").value = city;
      form.requestSubmit();
    }
  });
  await page.waitForURL(u => u.searchParams.get("q") === "Boxholm");
  await ready();
  assert.equal(await input.inputValue(), "Boxholm");
  await page.getByRole("link", { name: "Rensa", exact: true }).click();
  await clear.waitFor({ state: "detached" });
  await ready();
  assert.equal(await input.inputValue(), "");
  assert.equal(documents, 0);
  assert.deepEqual(errors, []);
  console.log("PASS mobile photos, guest login destination, history, keyboard focus, latest search and reset");
} finally {
  await browser.close();
}
