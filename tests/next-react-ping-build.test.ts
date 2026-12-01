import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { manifest, replacements, hydrationReplacements } from "../scripts/patch-next-react-ping.mjs";
import { verifyNextReactPingBuild } from "../scripts/verify-next-react-ping-build.mjs";

const require = createRequire(import.meta.url);
const { minify } = require("next/dist/build/swc");
const nextRoot = dirname(require.resolve("next/package.json"));
const roots: string[] = [];
const compiled: Record<string, { original: string; pingOnly: string; patched: string; patchedInline: string }> = {};

function functionSource(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n}", start);
  if (start < 0 || end < 0) throw new Error("Missing production renderer fixture");
  return source.slice(start, end + 2);
}

beforeAll(async () => {
  // The real pinned SWC minifier may fold our nested ternary. The artifact
  // check must prove behavior regardless of names or that optimization.
  for (const channel of manifest.channels) {
    const path = join(nextRoot, "dist/compiled", channel.reactDomPackage, "cjs/react-dom-client.production.js");
    const renderer = readFileSync(path, "utf8");
    const ping = functionSource(renderer, "pingSuspendedRoot");
    const replay = functionSource(renderer, "replaySuspendedUnitOfWork");
    const helper = functionSource(renderer, "popHydrationStateOnInterruptedWork");
    const patched = `self.fixtureRenderer=${ping};${helper};self.fixtureReplay=${replay};`;
    const original = patched.replace(replacements.production.after, replacements.production.before);
    const pingOnly = patched.replace(hydrationReplacements.production.callAfter, hydrationReplacements.production.callBefore);
    const patchedInline = `(()=>{${patched}})();`;
    compiled[channel.reactDomPackage] = { original: "", pingOnly: "", patched: "", patchedInline: "" };
    for (const [name, source] of Object.entries({ original, pingOnly, patched, patchedInline })) {
      const result = await minify(`self.fixtureReactVersion=${JSON.stringify(channel.reactVersion)};${source}`, { compress: true, mangle: true });
      compiled[channel.reactDomPackage][name as keyof typeof compiled[string]] = result.code;
    }
  }
});
afterAll(() => { for (const root of roots) rmSync(root, { force: true, recursive: true }); });

function buildFixture(chunks: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "next-react-build-"));
  roots.push(root);
  const files = Object.keys(chunks).map((name) => `static/chunks/${name}.js`);
  writeFileSync(join(root, "BUILD_ID"), "synthetic-production-artifact");
  writeFileSync(join(root, "app-build-manifest.json"), JSON.stringify({ pages: { "/page": files } }));
  mkdirSync(join(root, "static/chunks"), { recursive: true });
  for (const [name, content] of Object.entries(chunks)) writeFileSync(join(root, `static/chunks/${name}.js`), content);
  return root;
}

describe("patched dependency cache identity", () => {
  it("changes the filesystem cache version once while preserving Next's existing options", () => {
    const config = { cache: { type: "filesystem", version: "next-existing-version", name: "client-production", cacheDirectory: "/tmp/existing-cache", buildDependencies: { config: ["next.config.ts"] } }, output: { publicPath: "/_next/" } };
    const returned = nextConfig.webpack!(config, {} as never);
    expect(returned).toBe(config);
    expect(config.cache.version).toMatch(/^next-existing-version\|faddebo-react-ping-[a-f0-9]{64}$/);
    const firstVersion = config.cache.version;
    nextConfig.webpack!(config, {} as never);
    expect(config.cache.version).toBe(firstVersion);
    expect(config.cache.name).toBe("client-production");
    expect(config.cache.cacheDirectory).toBe("/tmp/existing-cache");
    expect(config.cache.buildDependencies).toEqual({ config: ["next.config.ts"] });
    expect(config.output.publicPath).toBe("/_next/");
  });

  it("does not enable caching or alter memory-only cache choices", () => {
    for (const cache of [false, true, undefined, { type: "memory", maxGenerations: 4 }]) {
      const config = { cache };
      nextConfig.webpack!(config, {} as never);
      expect(config.cache).toBe(cache);
    }
  });
});

describe("emitted production renderer gate", () => {
  it.each(["react-dom", "react-dom-experimental"])("rejects the cached original %s even when installed dependencies are patched", (channel) => {
    const root = buildFixture({ renderer: compiled[channel].original });
    expect(() => verifyNextReactPingBuild({ buildDirectory: root })).toThrow("failed synchronous ping recovery");
  });

  it.each(["react-dom", "react-dom-experimental"])("accepts the actual SWC-minified patched %s with async/urgent controls", (channel) => {
    const root = buildFixture({ renderer: compiled[channel].patched });
    const result = verifyNextReactPingBuild({ buildDirectory: root });
    expect(result.buildId).toBe("synthetic-production-artifact");
    expect(result.verified).toHaveLength(1);
    expect(result.verified[0].file).toBe("static/chunks/renderer.js");
    expect(result.verified[0].hydration).toBeDefined();
  });

  it.each(["react-dom", "react-dom-experimental"])("rejects the cached ping-only %s even with the unused hydration helper present", (channel) => {
    const root = buildFixture({ renderer: compiled[channel].pingOnly });
    expect(() => verifyNextReactPingBuild({ buildDirectory: root })).toThrow("cursor restore helper");
  });

  it.each(["react-dom", "react-dom-experimental"])("executes %s hydration restore after SWC inlines the helper into its replay branch", (channel) => {
    const root = buildFixture({ renderer: compiled[channel].patchedInline });
    const result = verifyNextReactPingBuild({ buildDirectory: root });
    expect(result.verified[0].hydration.helper).toBe("inline");
  });

  it("rejects a stale renderer even when another emitted renderer is correct", () => {
    const root = buildFixture({ current: compiled["react-dom"].patched, stale: compiled["react-dom"].original });
    expect(() => verifyNextReactPingBuild({ buildDirectory: root })).toThrow("failed synchronous ping recovery");
  });

  it("rejects a missing renderer instead of treating absence as success", () => {
    const root = buildFixture({ unrelated: "self.fixture = true;" });
    expect(() => verifyNextReactPingBuild({ buildDirectory: root })).toThrow("No verifiable App Router React renderer");
  });

  it("rejects an unexpected runtime version and unknown renderer shape", () => {
    const root = buildFixture({ renderer: compiled["react-dom"].patched.replace(manifest.channels[0].reactVersion, "19.3.0") });
    expect(() => verifyNextReactPingBuild({ buildDirectory: root })).toThrow("Unrecognized React version");
    writeFileSync(join(root, "static/chunks/renderer.js"), `self.version=${JSON.stringify(manifest.channels[0].reactVersion)};self.pingCache={};self.suspendedLanes=0;self.warmLanes=0;`);
    expect(() => verifyNextReactPingBuild({ buildDirectory: root })).toThrow("Unrecognized emitted React renderer structure");
  });

  it("reads only explicit App Router artifacts and rejects escaped manifest paths", () => {
    const root = buildFixture({ renderer: compiled["react-dom"].patched });
    // An unreferenced legacy Pages Router chunk is not the App Router renderer.
    writeFileSync(join(root, "static/chunks/legacy-framework.js"), compiled["react-dom"].original);
    expect(verifyNextReactPingBuild({ buildDirectory: root }).verified).toHaveLength(1);
    writeFileSync(join(root, "app-build-manifest.json"), JSON.stringify({ pages: { "/page": ["static/chunks/../../../outside.js"] } }));
    expect(() => verifyNextReactPingBuild({ buildDirectory: root })).toThrow("Unexpected emitted chunk path");
  });
});
