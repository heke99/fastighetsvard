// Run from the repository root. Real React and Chromium with a local receipt spy.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = await build({
  stdin: {
    contents: `
      import {createRoot} from "react-dom/client";
      import {MaintenanceReadObserver} from "./src/components/admin/MaintenanceReadObserver";
      window.called = [];
      createRoot(document.querySelector("main")).render(
        <MaintenanceReadObserver requestId="test" initialSnapshot="ok" commentIds={["other"]}/>
      );`,
    resolveDir: process.cwd(), loader: "tsx",
  },
  bundle: true, jsx: "automatic", write: false,
  plugins: [{
    name: "local-receipts",
    setup(builder) {
      builder.onResolve({ filter: /state-actions$/ }, () => ({ path: "actions", namespace: "test" }));
      builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({
        contents: 'export async function markVisibleMaintenanceCommunication(...args){window.called.push(args);if(window.failOnce){window.failOnce=false;throw new Error("transport")}return {status:"success"}}',
      }));
    },
  }],
});
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  for (const width of [375, 1280]) {
    const retry = await browser.newPage({ viewport: { width, height: 600 } });
    await retry.setContent(`
      <main></main>
      <div id="maintenance-case-test">
        <p data-maintenance-read="other" style="margin-top:1300px;height:80px">Reply</p>
        <p data-maintenance-read="initial" style="margin-top:1300px;height:80px">Unseen</p>
      </div>`);
    await retry.evaluate(() => { window.failOnce = true; });
    await retry.addScriptTag({ content: bundle.outputFiles[0].text });
    await retry.locator('[data-maintenance-read="other"]').scrollIntoViewIfNeeded();
    const button = retry.getByRole("button", { name: "Försök igen med läsmarkeringen" });
    await button.waitFor();
    await retry.evaluate(() => window.scrollTo(0, 0));
    await retry.waitForFunction(() => document.querySelector('[data-maintenance-read="other"]').getBoundingClientRect().top > innerHeight);
    await button.click();
    await button.waitFor({ state: "hidden", timeout: 5000 });
    assert.deepEqual(await retry.evaluate(() => window.called), [["test", ["other"], null], ["test", ["other"], null]], "only retry the failed visible snapshot");
    await retry.close();
    console.log("Read receipt retry passed at", width);
  }
  for (const width of [320, 375, 768, 1024, 1280, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.setContent(`
      <header class="sticky" style="position:sticky;top:0;height:173px;z-index:40;background:white">Header</header>
      <main></main><div id="maintenance-case-test">
        <p data-maintenance-read="initial" style="position:absolute;top:20px;height:56px">Initial</p>
        <p data-maintenance-read="other" style="position:absolute;top:1450px;height:1100px">Other</p>
      </div>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.waitForSelector("main p");
    const calls = () => page.evaluate(() => window.called);
    await page.waitForTimeout(500);
    assert.deepEqual(await calls(), [], "covered by sticky header");
    await page.evaluate(() => new Promise(resolve => {
      window.scrollTo(0, 1200);
      window.setTimeout(() => { window.scrollTo(0, 0); resolve(); }, 90);
    }));
    await page.waitForTimeout(330);
    assert.deepEqual(await calls(), [], "brief scroll");
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      window.scrollTo(0, 1200);
    });
    await page.waitForTimeout(450);
    assert.deepEqual(await calls(), [], "hidden tab");
    await page.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.called.length > 0);
    assert.deepEqual(await calls(), [['test', ['other'], null]], "long reply");
    await page.evaluate(() => {
      document.querySelector('header').style.height = '8px';
      window.scrollTo(0, 0);
    });
    await page.waitForFunction(() => window.called.length > 1);
    assert.deepEqual(await calls(), [['test', ['other'], null], ['test', [], 'ok']], "resized header");
    console.log("K101 passed at", width);
    await page.close();
    if (width >= 1024) {
      const partial = await browser.newPage({ viewport: { width, height: 800 } });
      await partial.setContent(`
        <header id="admin-header" class="lg:sticky" style="position:sticky;top:0;height:173px;z-index:40;background:white">Header</header>
        <main></main><div id="maintenance-case-test">
          <p data-maintenance-read="initial" style="position:absolute;top:155px;height:40px">Initial</p>
        </div>`);
      await partial.addScriptTag({ content: bundle.outputFiles[0].text });
      await partial.waitForSelector("main p");
      await partial.waitForTimeout(500);
      assert.deepEqual(await partial.evaluate(() => window.called), [], "short reply partially obscured by admin header");
      await partial.evaluate(() => { document.querySelector("#admin-header").style.height = "8px"; });
      await partial.waitForFunction(() => window.called.length > 0);
      assert.deepEqual(await partial.evaluate(() => window.called), [["test", [], "ok"]]);
      await partial.close();
      console.log("K131 passed at", width);
    }
  }
} finally {
  await browser.close();
}
