import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { applyNextReactPingPatch, hydrationReplacements, manifest, replacements } from "../scripts/patch-next-react-ping.mjs";

const require = createRequire(import.meta.url);
const nextRoot = dirname(require.resolve("next/package.json"));
const temporaryRoots: string[] = [];
const hash = (source: string) => createHash("sha256").update(source).digest("hex");
type RendererFile = { path: string; mode: "development" | "production"; beforeSha256: string; pingOnlySha256: string; afterSha256: string };

// Tests exercise the real pinned renderers, including the before-patch negative
// control. Reverse both hydration hunks and the ping hunk only when the full
// combined, intermediate and upstream hashes prove every reconstruction.
const originals = new Map<string, string>(manifest.files.map((file) => {
  let source = readFileSync(join(nextRoot, file.path), "utf8");
  if (hash(source) === file.afterSha256) {
    const hydration = hydrationReplacements[file.mode as keyof typeof hydrationReplacements];
    for (const hunk of ["helper", "call"] as const) {
      expect(source.split(hydration[`${hunk}After`]).length).toBe(2);
      source = source.replace(hydration[`${hunk}After`], hydration[`${hunk}Before`]);
    }
    expect(hash(source)).toBe(file.pingOnlySha256);
  }
  if (hash(source) === file.pingOnlySha256) {
    const replacement = replacements[file.mode as keyof typeof replacements];
    expect(source.split(replacement.after).length).toBe(2);
    source = source.replace(replacement.after, replacement.before);
  }
  expect(hash(source)).toBe(file.beforeSha256);
  return [file.path, source];
}));

function installation(stage: "original" | "ping-only" = "original") {
  const root = mkdtempSync(join(tmpdir(), "next-react-ping-"));
  temporaryRoots.push(root);
  const metadata = ["package.json", ...manifest.channels.flatMap((channel) => [
    `dist/compiled/${channel.reactDomPackage}/package.json`,
    ...["development", "production"].map((mode) => `dist/compiled/${channel.reactPackage}/cjs/react.${mode}.js`),
  ])];
  for (const relative of metadata) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    copyFileSync(join(nextRoot, relative), join(root, relative));
  }
  for (const [relative, source] of originals) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    const file = manifest.files.find((entry) => entry.path === relative)!;
    const ping = replacements[file.mode as keyof typeof replacements];
    const contents = stage === "ping-only" ? source.replace(ping.before, ping.after) : source;
    expect(hash(contents)).toBe(stage === "ping-only" ? file.pingOnlySha256 : file.beforeSha256);
    writeFileSync(join(root, relative), contents);
  }
  return root;
}

afterAll(() => { for (const root of temporaryRoots) rmSync(root, { recursive: true, force: true }); });

describe("Next bundled React patch integrity", () => {
  it("patches the ten known renderers, verifies every output and is idempotent", () => {
    const root = installation();
    expect(applyNextReactPingPatch({ nextRoot: root })).toEqual({ nextVersion: "15.5.29", patched: 10, verified: 10 });
    const times = manifest.files.map((file) => statSync(join(root, file.path)).mtimeMs);
    expect(applyNextReactPingPatch({ nextRoot: root })).toEqual({ nextVersion: "15.5.29", patched: 0, verified: 10 });
    expect(applyNextReactPingPatch({ nextRoot: root, checkOnly: true }).patched).toBe(0);
    manifest.files.forEach((file, index) => {
      expect(hash(readFileSync(join(root, file.path), "utf8"))).toBe(file.afterSha256);
      expect(statSync(join(root, file.path)).mtimeMs).toBe(times[index]);
    });
  });

  it("refuses a build with unpatched bundles and leaves them untouched", () => {
    const root = installation();
    expect(() => applyNextReactPingPatch({ nextRoot: root, checkOnly: true })).toThrow("10 Next React renderers are unpatched");
    for (const file of manifest.files) expect(hash(readFileSync(join(root, file.path), "utf8"))).toBe(file.beforeSha256);
  });

  it("upgrades the ten known ping-only bundles while rejecting them for a build", () => {
    const root = installation("ping-only");
    expect(() => applyNextReactPingPatch({ nextRoot: root, checkOnly: true })).toThrow("10 Next React renderers are unpatched");
    for (const file of manifest.files) expect(hash(readFileSync(join(root, file.path), "utf8"))).toBe(file.pingOnlySha256);
    expect(applyNextReactPingPatch({ nextRoot: root })).toEqual({ nextVersion: "15.5.29", patched: 10, verified: 10 });
    for (const file of manifest.files) expect(hash(readFileSync(join(root, file.path), "utf8"))).toBe(file.afterSha256);
  });

  it("rejects an unknown file before modifying any known file", () => {
    const root = installation();
    const last = manifest.files.at(-1)!;
    writeFileSync(join(root, last.path), originals.get(last.path)! + "\n// Unexpected dependency contents\n");
    expect(() => applyNextReactPingPatch({ nextRoot: root })).toThrow("Unknown SHA256");
    for (const file of manifest.files.slice(0, -1)) expect(hash(readFileSync(join(root, file.path), "utf8"))).toBe(file.beforeSha256);
  });

  it("rejects an incomplete hydration hunk before upgrading any ping-only bundle", () => {
    const root = installation("ping-only");
    const last = manifest.files.at(-1)!;
    const hydration = hydrationReplacements[last.mode as keyof typeof hydrationReplacements];
    const lastPath = join(root, last.path);
    const partial = readFileSync(lastPath, "utf8").replace(hydration.helperBefore, hydration.helperAfter);
    writeFileSync(lastPath, partial);
    expect(() => applyNextReactPingPatch({ nextRoot: root })).toThrow("Unknown SHA256");
    expect(readFileSync(lastPath, "utf8")).toBe(partial);
    for (const file of manifest.files.slice(0, -1)) expect(hash(readFileSync(join(root, file.path), "utf8"))).toBe(file.pingOnlySha256);
  });

  it("rejects an unreviewed Next release even when its bundles otherwise match", () => {
    const root = installation();
    const packagePath = join(root, "package.json");
    const nextPackage = JSON.parse(readFileSync(packagePath, "utf8"));
    writeFileSync(packagePath, JSON.stringify({ ...nextPackage, version: "15.5.30" }));
    expect(() => applyNextReactPingPatch({ nextRoot: root })).toThrow("Next version: expected 15.5.29");
    expect(hash(readFileSync(join(root, manifest.files[0].path), "utf8"))).toBe(manifest.files[0].beforeSha256);
  });

  it("rejects a mismatched bundled React peer or actual runtime version", () => {
    const root = installation();
    const domPath = join(root, "dist/compiled/react-dom/package.json");
    const domPackage = JSON.parse(readFileSync(domPath, "utf8"));
    writeFileSync(domPath, JSON.stringify({ ...domPackage, peerDependencies: { react: "19.3.0" } }));
    expect(() => applyNextReactPingPatch({ nextRoot: root })).toThrow("react-dom React peer");
    writeFileSync(domPath, JSON.stringify(domPackage));
    const reactPath = join(root, "dist/compiled/react-experimental/cjs/react.production.js");
    writeFileSync(reactPath, readFileSync(reactPath, "utf8").replace(manifest.channels[1].reactVersion, "19.3.0"));
    expect(() => applyNextReactPingPatch({ nextRoot: root })).toThrow("react-experimental/production runtime version");
  });

  it("safely completes a known partially patched installation", () => {
    const root = installation();
    applyNextReactPingPatch({ nextRoot: root });
    const file = manifest.files.at(-1)!;
    writeFileSync(join(root, file.path), originals.get(file.path)!);
    const intermediate = manifest.files.at(-2)!;
    const ping = replacements[intermediate.mode as keyof typeof replacements];
    writeFileSync(join(root, intermediate.path), originals.get(intermediate.path)!.replace(ping.before, ping.after));
    expect(() => applyNextReactPingPatch({ nextRoot: root, checkOnly: true })).toThrow("2 Next React renderers are unpatched");
    expect(applyNextReactPingPatch({ nextRoot: root }).patched).toBe(2);
    expect(applyNextReactPingPatch({ nextRoot: root, checkOnly: true }).verified).toBe(10);
  });

  it("verifies the installed renderers and npm install/build entry points", () => {
    expect(applyNextReactPingPatch({ checkOnly: true })).toEqual({ nextVersion: "15.5.29", patched: 0, verified: 10 });
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
    expect(pkg.scripts.postinstall).toBe("node scripts/patch-next-react-ping.mjs");
    expect(pkg.scripts.build).toBe("node scripts/patch-next-react-ping.mjs --check && next build && node scripts/verify-next-react-ping-build.mjs");
    expect(pkg.scripts["vercel-build"]).toBe("npm run build");
    expect(lock.packages[""].hasInstallScript).toBe(true);
    expect(lock.packages["node_modules/next"].version).toBe(manifest.nextVersion);
  });
});

// These functions run verbatim from each known compiled bundle. We do not
// replace the lane-selection algorithm with a model of our expected result.
function functionSource(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`Missing renderer function ${name}`);
  const lineStart = source.lastIndexOf("\n", start) + 1;
  const indent = source.slice(lineStart, start);
  const end = source.indexOf(`\n${indent}}`, start);
  if (end < 0) throw new Error(`Unterminated renderer function ${name}`);
  return source.slice(start, end + indent.length + 2);
}

function renderer(source: string, lane = 2048, exitStatus = 4) {
  const root = { pendingLanes: lane, suspendedLanes: 0, pingedLanes: 0, warmLanes: 0, pingCache: null as WeakMap<object, Set<number>> | null, expirationTimes: Array(31).fill(-1) };
  const schedule = vi.fn();
  const freshStack = vi.fn();
  const context = createContext({
    root,
    workInProgressRoot: root,
    workInProgressRootRenderLanes: lane,
    workInProgressRootExitStatus: exitStatus,
    workInProgressRootPingedLanes: 0,
    workInProgressRootInterleavedUpdatedLanes: 0,
    workInProgressSuspendedRetryLanes: lane,
    workInProgressRootDidAttachPingListener: false,
    executionContext: 2,
    RenderContext: 2,
    NoContext: 0,
    RootSuspendedWithDelay: 4,
    RootSuspended: 3,
    FALLBACK_THROTTLE_MS: 300,
    globalMostRecentFallbackTime: 0,
    now: () => 100,
    now$1: () => 100,
    PossiblyWeakMap: WeakMap,
    isDevToolsPresent: false,
    isConcurrentActEnvironment: () => false,
    ReactSharedInternals: { actQueue: [] },
    blockingUpdateTime: 0,
    transitionUpdateTime: 0,
    clz32: Math.clz32,
    prepareFreshStack: freshStack,
    ensureRootIsScheduled: schedule,
    console,
  });
  const names = ["attachPingListener", "pingSuspendedRoot", "markRootSuspended", "getNextLanes", "getHighestPriorityLanes"];
  runInContext(names.map((name) => functionSource(source, name)).join("\n"), context);
  return { root, context, schedule, freshStack };
}

// Decode a real Flight stream. No React chunk/thenable implementation is mocked.
// Only unused webpack module loading is rejected because this payload contains
// plain data, and the browser-only decoder is being exercised in Node.
async function flightResource(experimental: boolean) {
  const channel = experimental ? "react-server-dom-webpack-experimental" : "react-server-dom-webpack";
  const filename = require.resolve(`next/dist/compiled/${channel}/cjs/react-server-dom-webpack-client.browser.production.js`);
  const exports: Record<string, any> = {};
  runInNewContext(readFileSync(filename, "utf8"), {
    exports,
    require,
    TextDecoder,
    ReadableStream,
    __webpack_require__: { u: () => { throw new Error("The plain Flight fixture must not load webpack modules"); } },
  }, { filename });
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(value) { controller = value; } });
  const root = exports.createFromReadableStream(stream, {});
  controller.enqueue(new TextEncoder().encode('0:{"value":"$@1"}\n'));
  const model = await root;
  expect(model.value.status).toBe("pending");
  return {
    chunk: model.value,
    async resolve() {
      controller.enqueue(new TextEncoder().encode('1:"ready"\n'));
      // Drain stream processing; this is not a renderer update or a retry timer.
      await new Promise<void>((done) => setImmediate(done));
    },
    close() { controller.close(); },
  };
}

const patchedFixture = installation();
applyNextReactPingPatch({ nextRoot: patchedFixture });

describe.each(manifest.files as RendererFile[])("Flight retry: $path", (file) => {
  const before = originals.get(file.path)!;
  const after = readFileSync(join(patchedFixture, file.path), "utf8");
  const experimental = file.path.includes("react-dom-experimental/");

  it.each([
    { label: "transition suspended with delay", lane: 2048, exitStatus: 4 },
    { label: "throttled suspended retry", lane: 4194304, exitStatus: 3 },
  ])("recovers a synchronous Flight ping during $label without another update", async ({ lane, exitStatus }) => {
    for (const [source, expectedNext] of [[before, 0], [after, lane]] as const) {
      const resource = await flightResource(experimental);
      try {
        await resource.resolve();
        expect(resource.chunk.status).toBe("resolved_model");
        const state = renderer(source, lane, exitStatus);
        state.context.attachPingListener(state.root, resource.chunk, lane);
        expect(resource.chunk.status).toBe("fulfilled");
        expect(state.root.pingCache?.has(resource.chunk)).toBe(false);
        expect(state.schedule).toHaveBeenCalledOnce();
        expect(state.freshStack).not.toHaveBeenCalled();
        state.context.markRootSuspended(state.root, lane, 0, true);
        expect(state.context.getNextLanes(state.root, 0, false)).toBe(expectedNext);
        expect(state.context.workInProgressRootPingedLanes).toBe(expectedNext);
      } finally { resource.close(); }
    }
  });

  it("preserves asynchronous Flight pings and stack restart outside render", async () => {
    for (const source of [before, after]) {
      const resource = await flightResource(experimental);
      try {
        const state = renderer(source);
        state.context.attachPingListener(state.root, resource.chunk, 2048);
        expect(resource.chunk.status).toBe("pending");
        state.context.markRootSuspended(state.root, 2048, 0, true);
        expect(state.context.getNextLanes(state.root, 0, false)).toBe(0);
        state.context.executionContext = 0;
        await resource.resolve();
        expect(resource.chunk.status).toBe("fulfilled");
        expect(state.freshStack).toHaveBeenCalledExactlyOnceWith(state.root, 0);
        expect(state.context.getNextLanes(state.root, 0, false)).toBe(2048);
      } finally { resource.close(); }
    }
  });

  it("preserves urgent lane progress when no delayed restart is required", async () => {
    for (const source of [before, after]) {
      const resource = await flightResource(experimental);
      try {
        await resource.resolve();
        const state = renderer(source, 2, 3);
        state.context.attachPingListener(state.root, resource.chunk, 2);
        state.context.markRootSuspended(state.root, 2, 0, true);
        expect(state.context.getNextLanes(state.root, 0, false)).toBe(2);
        expect(state.freshStack).not.toHaveBeenCalled();
      } finally { resource.close(); }
    }
  });
});
