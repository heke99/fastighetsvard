import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { applyNextReactPingPatch, hydrationReplacements, manifest } from "./patch-next-react-ping.mjs";

// Whole-renderer browser regression for React c18662405 / issue 37584. The
// negative control removes only this backport from temporary source copies;
// installed dependencies and the existing render-phase ping fix stay intact.
const require = createRequire(import.meta.url);
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const nextRoot = dirname(require.resolve("next/package.json"));
const sha256 = value => createHash("sha256").update(value).digest("hex");
applyNextReactPingPatch({ checkOnly: true });
const compiledWebpack = require("next/dist/compiled/webpack/webpack");
compiledWebpack.init();
const { webpack } = compiledWebpack;

const clientSource = `
import React from "next/dist/compiled/react";
import { hydrateRoot } from "next/dist/compiled/react-dom/client";
const query = new URLSearchParams(location.search);
const container = document.getElementById("container");
const serverTarget = container.querySelector("#target");
const serverChild = container.querySelector("#child");
const errors = [], events = [];
window.__hydrationProbe = { ready: false };
function pendingChunk(value) {
  const listeners = [];
  const chunk = { status: "pending", value: null, reason: null,
    then(resolve) {
      if (chunk.status === "fulfilled") resolve(chunk.value);
      else listeners.push(resolve);
    }
  };
  const fulfill = () => {
    events.push("chunk fulfilled");
    chunk.status = "fulfilled"; chunk.value = value;
    listeners.splice(0).forEach(listener => listener(value));
  };
  if (query.get("resolve") === "late") setTimeout(fulfill, 100);
  else queueMicrotask(fulfill);
  return chunk;
}
const lazyNode = React.lazy(() => {
  events.push("read pending lazy node");
  return pendingChunk({ default: React.createElement(query.get("mismatch") === "1" ? "article" : "section", { id: "child" }, "lazy child") });
});
function App() {
  React.useEffect(() => { events.push("commit effect"); window.__hydrationProbe.ready = true; }, []);
  return React.createElement("div", { id: "outer" },
    React.createElement("p", { id: "before" }, "before"),
    React.createElement("div", { id: "target" }, lazyNode),
    React.createElement("p", { id: "after" }, "after"));
}
window.__readHydrationProbe = () => ({ reactVersion: React.version, errors, events,
  targetPreserved: container.querySelector("#target") === serverTarget,
  childPreserved: container.querySelector("#child") === serverChild,
  html: container.innerHTML });
const hydrate = () => hydrateRoot(container, React.createElement(App), {
  onRecoverableError(error, info) { errors.push({ message: error.message, componentStack: info.componentStack }); }
});
if (query.get("transition") === "0") hydrate(); else React.startTransition(hydrate);
`;

async function bundleRenderer(directory, mode, patched, sources) {
  const variant = `${mode}-${patched ? "patched" : "baseline"}`;
  const entry = manifest.files.find(file => file.path === `dist/compiled/react-dom/cjs/react-dom-client.${mode}.js`);
  assert.ok(entry, `Missing manifest entry for ${mode}`);
  let source = await readFile(join(nextRoot, entry.path), "utf8");
  assert.equal(sha256(source), entry.afterSha256, `${mode}: installed renderer identity`);
  if (!patched) {
    for (const hunk of ["call", "helper"]) {
      const after = hydrationReplacements[mode][`${hunk}After`];
      const before = hydrationReplacements[mode][`${hunk}Before`];
      assert.equal(source.split(after).length - 1, 1, `${mode}: one reversible ${hunk} hunk`);
      source = source.replace(after, before);
    }
    assert.equal(sha256(source), entry.pingOnlySha256, `${mode}: exact earlier ping-only baseline`);
  }
  const renderer = join(directory, `${variant}-renderer.js`);
  await writeFile(renderer, source);
  sources.push({ variant, path: entry.path, installedSha256: entry.afterSha256, effectiveSha256: sha256(source) });
  const compiler = webpack({
    context: repo, mode, target: "web", cache: false, devtool: false,
    entry: join(directory, "client.js"),
    output: { path: directory, filename: `${variant}.js` },
    resolve: { modules: [join(repo, "node_modules")] },
    optimization: { minimize: false },
    plugins: [new webpack.NormalModuleReplacementPlugin(/react-dom-client\.(?:production|development)\.js$/, resource => {
      resource.request = renderer;
    })],
  });
  try {
    await new Promise((accept, reject) => compiler.run((error, stats) => {
      if (error) reject(error);
      else if (stats.hasErrors()) reject(new Error(stats.toString({ all: false, errors: true })));
      else accept();
    }));
  } finally {
    await new Promise((accept, reject) => compiler.close(error => error ? reject(error) : accept()));
  }
  return [variant, await readFile(join(directory, `${variant}.js`), "utf8")];
}

async function renderServerHtml() {
  // The actual bundled Fizz renderer supplies the initial HTML. Both browser
  // modes hydrate this same immutable tree, including the lazy child node.
  process.env.NODE_ENV = "production";
  const React = require("next/dist/compiled/react");
  const { renderToPipeableStream } = require("next/dist/compiled/react-dom/server.node");
  const lazyNode = React.lazy(() => ({
    status: "fulfilled", value: { default: React.createElement("section", { id: "child" }, "lazy child") },
    then(accept) { accept(this.value); },
  }));
  const tree = React.createElement("div", { id: "outer" },
    React.createElement("p", { id: "before" }, "before"),
    React.createElement("div", { id: "target" }, lazyNode),
    React.createElement("p", { id: "after" }, "after"));
  return await new Promise((accept, reject) => {
    const stream = new PassThrough();
    let html = "";
    stream.setEncoding("utf8");
    stream.on("data", chunk => html += chunk);
    stream.on("end", () => accept({ html, reactVersion: React.version }));
    stream.on("error", reject);
    const rendering = renderToPipeableStream(tree, {
      onAllReady() { rendering.pipe(stream); }, onError: reject,
    });
  });
}

const directory = await mkdtemp(join(tmpdir(), "faddebo-hydration-"));
let server, browser;
const report = { nextVersion: manifest.nextVersion, upstreamFix: manifest.hydrationUpstreamCommit, sources: [], cases: [] };
try {
  await writeFile(join(directory, "client.js"), clientSource);
  const bundles = new Map();
  for (const mode of ["production", "development"]) {
    for (const patched of [false, true]) {
      const [variant, bundle] = await bundleRenderer(directory, mode, patched, report.sources);
      bundles.set(`/${variant}.js`, bundle);
    }
  }
  const rendered = await renderServerHtml();
  report.reactVersion = rendered.reactVersion;
  const expectedHtml = '<div id="outer"><p id="before">before</p><div id="target"><section id="child">lazy child</section></div><p id="after">after</p></div>';
  assert.equal(rendered.html, expectedHtml);
  console.log("React hydration renderer identities", JSON.stringify({ nextVersion: report.nextVersion, reactVersion: report.reactVersion, sources: report.sources }));
  server = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    response.setHeader("Cache-Control", "no-store");
    if (url.pathname === "/favicon.ico") { response.writeHead(204); response.end(); return; }
    if (bundles.has(url.pathname)) {
      response.setHeader("Content-Type", "text/javascript");
      response.end(bundles.get(url.pathname));
      return;
    }
    const variant = url.searchParams.get("bundle");
    if (!bundles.has(`/${variant}.js`)) { response.writeHead(404); response.end(); return; }
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><html><head><title>Hydration replay regression</title></head><body><div id="container">${rendered.html}</div><script src="/${variant}.js"></script></body></html>`);
  });
  await new Promise(accept => server.listen(0, "127.0.0.1", accept));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  report.browserVersion = browser.version();
  for (const mode of ["production", "development"]) {
    for (const patched of [false, true]) {
      for (const scenario of ["replay", "no-transition", "late", "real-mismatch"]) {
        const variant = `${mode}-${patched ? "patched" : "baseline"}`;
        const samples = [];
        const loads = scenario === "replay" ? 20 : 3;
        for (let index = 0; index < loads; index++) {
          const context = await browser.newContext();
          try {
            const page = await context.newPage();
            const pageErrors = [], consoleErrors = [];
            page.on("pageerror", error => pageErrors.push(error.message));
            page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
            const url = new URL(origin);
            url.searchParams.set("bundle", variant);
            if (scenario === "no-transition") url.searchParams.set("transition", "0");
            if (scenario === "late") url.searchParams.set("resolve", "late");
            if (scenario === "real-mismatch") url.searchParams.set("mismatch", "1");
            await page.goto(url.href);
            await page.waitForFunction(() => window.__hydrationProbe?.ready, null, { timeout: 10000 });
            samples.push({ ...await page.evaluate(() => window.__readHydrationProbe()), pageErrors, consoleErrors });
          } finally { await context.close(); }
        }
        const summary = {
          variant, scenario, loads,
          withHydrationError: samples.filter(sample => sample.errors.some(error => /hydration|#418/i.test(error.message))).length,
          withDiscardedServerDom: samples.filter(sample => !sample.targetPreserved || !sample.childPreserved).length,
          withUnexpectedError: samples.filter(sample => sample.pageErrors.length || sample.consoleErrors.length
            || sample.errors.some(error => !/hydration|#418/i.test(error.message))).length,
        };
        report.cases.push({ ...summary, samples });
        console.log("React hydration browser regression", JSON.stringify(summary));
      }
    }
  }
  if (process.env.FAD_REACT_HYDRATION_REPORT) {
    const output = resolve(process.env.FAD_REACT_HYDRATION_REPORT);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  }
  for (const result of report.cases) {
    const expectedError = result.scenario === "real-mismatch" || (result.scenario === "replay" && result.variant.endsWith("baseline"));
    assert.equal(result.withUnexpectedError, 0, `${result.variant}/${result.scenario}: unrelated browser error`);
    assert.equal(result.withHydrationError, expectedError ? result.loads : 0, `${result.variant}/${result.scenario}: hydration errors`);
    assert.equal(result.withDiscardedServerDom, expectedError ? result.loads : 0, `${result.variant}/${result.scenario}: server DOM identity`);
    for (const sample of result.samples) {
      assert.equal(sample.reactVersion, report.reactVersion, "Client and server use the same bundled React version");
      assert.deepEqual(sample.events, ["read pending lazy node", "chunk fulfilled", "commit effect"]);
      if (result.scenario !== "real-mismatch") assert.equal(sample.html, expectedHtml);
    }
  }
  console.log("React hydration browser regression passed: 116 Chromium document loads, exact ping-only negative controls, patched SSR DOM preservation, real mismatches still rejected.");
} finally {
  if (browser) await browser.close();
  if (server?.listening) await new Promise(accept => server.close(accept));
  await rm(directory, { recursive: true, force: true });
}
