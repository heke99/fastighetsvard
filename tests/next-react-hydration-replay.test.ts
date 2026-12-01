import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createContext, runInContext, type Context } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { hydrationReplacements, manifest, replacements } from "../scripts/patch-next-react-ping.mjs";

type RendererFile = {
  path: string;
  mode: "development" | "production";
  beforeSha256: string;
  pingOnlySha256: string;
  afterSha256: string;
};
type Fiber = {
  tag: number;
  return: Fiber | null;
  stateNode: object | null;
  alternate: Fiber | null;
  mode: number;
  type: string;
  pendingProps: { children: string };
  memoizedProps: unknown;
  memoizedState: null;
  ref: null;
};
const require = createRequire(import.meta.url);
const nextRoot = dirname(require.resolve("next/package.json"));
const hash = (source: string) => createHash("sha256").update(source).digest("hex");

function replaceExactlyOnce(source: string, before: string, after: string) {
  expect(source.split(before).length - 1).toBe(1);
  return source.replace(before, after);
}

// Reverse only reviewed bytes, then reconstruct both controls in memory. This
// remains deterministic during a known original/ping-only/combined installation.
function controls(file: RendererFile) {
  const ping = replacements[file.mode];
  const hydration = hydrationReplacements[file.mode];
  let original = readFileSync(join(nextRoot, file.path), "utf8");
  expect([file.beforeSha256, file.pingOnlySha256, file.afterSha256]).toContain(hash(original));
  if (hash(original) === file.afterSha256) {
    original = replaceExactlyOnce(original, hydration.callAfter, hydration.callBefore);
    original = replaceExactlyOnce(original, hydration.helperAfter, hydration.helperBefore);
    expect(hash(original)).toBe(file.pingOnlySha256);
  }
  if (hash(original) === file.pingOnlySha256) {
    original = replaceExactlyOnce(original, ping.after, ping.before);
  }
  expect(hash(original)).toBe(file.beforeSha256);
  const pingOnly = replaceExactlyOnce(original, ping.before, ping.after);
  expect(hash(pingOnly)).toBe(file.pingOnlySha256);
  const combined = replaceExactlyOnce(
    replaceExactlyOnce(pingOnly, hydration.helperBefore, hydration.helperAfter),
    hydration.callBefore,
    hydration.callAfter,
  );
  expect(hash(combined)).toBe(file.afterSha256);
  return { original, pingOnly, combined };
}

function functionSource(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`Missing renderer function ${name}`);
  const lineStart = source.lastIndexOf("\n", start) + 1;
  const indent = source.slice(lineStart, start);
  const end = source.indexOf(`\n${indent}}`, start);
  if (end < 0) throw new Error(`Unterminated renderer function ${name}`);
  return source.slice(start, end + indent.length + 2);
}

function fiber(tag: number, parent: Fiber | null, stateNode: object | null = {}): Fiber {
  return {
    tag, return: parent, stateNode, alternate: null, mode: 0, type: "div",
    pendingProps: { children: "resolved Flight child" }, memoizedProps: null,
    memoizedState: null, ref: null,
  };
}

// Execute the actual compiled replay and cursor/parent routines. The observed
// boundary is the next beginWork call: it must be able to reclaim the original
// host node. This is a renderer-boundary test, not a substitute for browser
// hydration; unrelated hook and host-context bookkeeping is recorded by spies.
function replayHarness(source: string, options: {
  tag?: number;
  hydrating?: boolean;
  matchingParent?: boolean;
  missingStateNode?: boolean;
  parentTag?: number;
} = {}) {
  const root = fiber(3, null);
  const parent = options.parentTag === 3 ? root : fiber(options.parentTag ?? 5, root);
  const bridge = fiber(0, parent);
  const node = { nodeType: 1, nodeName: "DIV" };
  const childNode = { nodeType: 1, nodeName: "SECTION" };
  const target = fiber(options.tag ?? 5, bridge, options.missingStateNode ? null : node);
  const unrelatedParent = fiber(5, root);
  const initialParent = options.matchingParent === false ? unrelatedParent : target;
  const nextFiber = fiber(6, target);
  let context!: Context;
  const beginWork = vi.fn(() => ({
    cursor: context.nextHydratableInstance,
    parent: context.hydrationParentFiber,
    hydrating: context.isHydrating,
    singletonContext: context.rootOrSingletonContext,
  }));
  const observed: ReturnType<typeof beginWork>[] = [];
  const resetHooks = vi.fn();
  const popTree = vi.fn();
  const popHost = vi.fn();
  const resetWork = vi.fn((work: Fiber) => work);
  const functionReplay = vi.fn(() => nextFiber);
  context = createContext({
    hydrationParentFiber: initialParent,
    nextHydratableInstance: childNode,
    isHydrating: options.hydrating ?? true,
    rootOrSingletonContext: false,
    entangledRenderLanes: 2048,
    workInProgressRootRenderLanes: 2048,
    workInProgress: target,
    ProfileMode: 2,
    NoMode: 0,
    resetHooksOnUnwind: resetHooks,
    popTreeContext: popTree,
    popHostContext: popHost,
    resetWorkInProgress: resetWork,
    replayFunctionComponent: functionReplay,
    beginWork: () => { observed.push(beginWork()); return nextFiber; },
    completeUnitOfWork: vi.fn(),
  });
  const entry = source.includes("function replayBeginWork(") ? "replayBeginWork" : "replaySuspendedUnitOfWork";
  const names = ["popToNextHostParent", "unwindInterruptedWork", "canHydrateInstance", entry];
  if (source.includes("function popHydrationStateOnInterruptedWork(")) names.push("popHydrationStateOnInterruptedWork");
  runInContext(names.map(name => functionSource(source, name)).join("\n"), context, { timeout: 100 });
  return {
    replay() { context[entry](target); },
    context, observed, node, childNode, target, parent, initialParent,
    beginWork, resetHooks, popTree, popHost, resetWork, functionReplay,
  };
}

describe.each(manifest.files as RendererFile[])("Hydration replay: $path", file => {
  const { original, pingOnly, combined } = controls(file);

  it("reclaims the same host node after an immediate resume; original and ping-only controls retain the wrong child cursor", () => {
    for (const [source, restoresCursor] of [[original, false], [pingOnly, false], [combined, true]] as const) {
      const state = replayHarness(source);
      state.replay();
      expect(state.observed).toHaveLength(1);
      expect(state.observed[0].cursor).toBe(restoresCursor ? state.node : state.childNode);
      expect(state.observed[0].parent).toBe(restoresCursor ? state.parent : state.target);
      expect(state.observed[0].hydrating).toBe(true);
      // The actual DOM matcher rejects the child SECTION in both old controls;
      // after restoration it returns the exact same DIV, without replacing it.
      expect(state.context.canHydrateInstance(state.observed[0].cursor, "div", {}, false))
        .toBe(restoresCursor ? state.node : null);
      expect(state.resetHooks).toHaveBeenCalledExactlyOnceWith(state.target);
      expect(state.popTree).toHaveBeenCalledExactlyOnceWith(state.target);
      expect(state.popHost).toHaveBeenCalledExactlyOnceWith(state.target);
      expect(state.resetWork).toHaveBeenCalledExactlyOnceWith(state.target, 2048);
    }
  });

  it("reenters the parent's hydration context after replaying an inserted host without claiming its node", () => {
    const state = replayHarness(combined, { hydrating: false });
    state.replay();
    expect(state.observed[0].hydrating).toBe(true);
    expect(state.observed[0].parent).toBe(state.parent);
    expect(state.observed[0].cursor).toBe(state.childNode);
  });

  it.each([true, false])("leaves a different hydration parent and cursor unchanged (hydrating=%s)", hydrating => {
    const state = replayHarness(combined, { hydrating, matchingParent: false });
    state.replay();
    expect(state.observed[0].parent).toBe(state.initialParent);
    expect(state.observed[0].cursor).toBe(state.childNode);
    expect(state.observed[0].hydrating).toBe(hydrating);
  });

  it("pops the matched parent without replacing the cursor with a null stateNode", () => {
    const state = replayHarness(combined, { missingStateNode: true });
    state.replay();
    expect(state.observed[0].parent).toBe(state.parent);
    expect(state.observed[0].cursor).toBe(state.childNode);
    expect(state.observed[0].hydrating).toBe(true);
  });

  it.each([3, 27])("restores root/singleton parent context through the actual parent traversal (tag=%s)", parentTag => {
    const state = replayHarness(combined, { parentTag });
    state.replay();
    expect(state.observed[0].parent).toBe(state.parent);
    expect(state.observed[0].cursor).toBe(state.node);
    expect(state.observed[0].singletonContext).toBe(true);
  });

  it.each([26, 27])("does not extend the upstream HostComponent restoration to another host tag (%s)", tag => {
    for (const source of [original, combined]) {
      const state = replayHarness(source, { tag });
      state.replay();
      expect(state.observed[0].parent).toBe(state.target);
      expect(state.observed[0].cursor).toBe(state.childNode);
      expect(state.resetHooks).not.toHaveBeenCalled();
      expect(state.popHost).toHaveBeenCalledExactlyOnceWith(state.target);
    }
  });

  it.each([0, 11, 15])("keeps function-component replay independent of host hydration restoration (tag=%s)", tag => {
    for (const source of [original, combined]) {
      const state = replayHarness(source, { tag });
      state.replay();
      expect(state.functionReplay).toHaveBeenCalledOnce();
      expect(state.beginWork).not.toHaveBeenCalled();
      expect(state.popHost).not.toHaveBeenCalled();
      expect(state.context.hydrationParentFiber).toBe(state.target);
      expect(state.context.nextHydratableInstance).toBe(state.childNode);
    }
  });
});
