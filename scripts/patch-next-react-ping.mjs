import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Backport the render-phase ping branch and HostComponent hydration replay
// restoration from these two merged React changes:
// https://github.com/react/react/commit/c0d218f0f3e02ed581f74096e56baa947213135d
// https://github.com/react/react/commit/c18662405cc436646411647f8a8965c1c0594c3c
// Keep Next's bundled React/ReactDOM versions and their existing MIT notices.
// See .agent-memory/next-react-ping-backport.md before changing these guards.
const require = createRequire(import.meta.url);
export const manifest = JSON.parse(readFileSync(new URL("./next-react-ping-manifest.json", import.meta.url), "utf8"));
export const replacements = {
  development: {
    before: "? (executionContext & RenderContext) === NoContext &&\n            prepareFreshStack(root, 0)",
    after: "? (executionContext & RenderContext) === NoContext\n            ? prepareFreshStack(root, 0)\n            : (workInProgressRootPingedLanes |= pingedLanes)",
  },
  production: {
    before: "? 0 === (executionContext & 2) && prepareFreshStack(root, 0)",
    after: "? 0 === (executionContext & 2)\n        ? prepareFreshStack(root, 0)\n        : (workInProgressRootPingedLanes |= pingedLanes)",
  },
};

function hydrationReplacement(mode) {
  const indent = mode === "development" ? "    " : "";
  const fiber = mode === "development" ? "unitOfWork" : "next";
  // DOM renderers always support hydration. Keep the remaining merged helper
  // semantics, including insertion recovery, without widening the tag-5 call.
  const helper = [
    "function popHydrationStateOnInterruptedWork(fiber) {",
    "  if (fiber !== hydrationParentFiber) return;",
    "  if (!isHydrating) {",
    "    popToNextHostParent(fiber);",
    "    isHydrating = true;",
    "    return;",
    "  }",
    "  popToNextHostParent(fiber);",
    "  if (fiber.tag === 5 && fiber.stateNode != null) {",
    "    nextHydratableInstance = fiber.stateNode;",
    "  }",
    "}",
  ].map((line) => indent + line).join("\n");
  const helperBefore = `${indent}function resetHydrationState() {`;
  const callBefore = `${indent}    case 5:\n${indent}      resetHooksOnUnwind(${fiber});\n${indent}    default:\n${indent}      unwindInterruptedWork(current, ${fiber}),`;
  return {
    helperBefore,
    helperAfter: `${helper}\n${helperBefore}`,
    callBefore,
    callAfter: callBefore.replace(`resetHooksOnUnwind(${fiber});`, `resetHooksOnUnwind(${fiber});\n${indent}      popHydrationStateOnInterruptedWork(${fiber});`),
  };
}

export const hydrationReplacements = {
  development: hydrationReplacement("development"),
  production: hydrationReplacement("production"),
};

const sha256 = (source) => createHash("sha256").update(source).digest("hex");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const requireEqual = (actual, expected, label) => {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${expected}, received ${String(actual)}. Review the upstream fix before updating the patch.`);
  }
};

function verifyVersions(nextRoot) {
  const next = readJson(join(nextRoot, "package.json"));
  requireEqual(next.name, "next", "Next package name");
  requireEqual(next.version, manifest.nextVersion, "Next version");
  for (const channel of manifest.channels) {
    const dom = readJson(join(nextRoot, "dist/compiled", channel.reactDomPackage, "package.json"));
    requireEqual(dom.name, `${channel.reactDomPackage}-builtin`, `${channel.reactDomPackage} package name`);
    requireEqual(dom.peerDependencies?.react, channel.reactPeerVersion, `${channel.reactDomPackage} React peer`);
    requireEqual(dom.dependencies?.scheduler, channel.schedulerVersion, `${channel.reactDomPackage} Scheduler dependency`);
    for (const mode of ["development", "production"]) {
      const path = join(nextRoot, "dist/compiled", channel.reactPackage, "cjs", `react.${mode}.js`);
      const source = readFileSync(path, "utf8");
      const versions = [...source.matchAll(/exports\.version = "([^"]+)";/g)];
      requireEqual(versions.length, 1, `${channel.reactPackage}/${mode} version declarations`);
      requireEqual(versions[0][1], channel.reactVersion, `${channel.reactPackage}/${mode} runtime version`);
    }
  }
}

/** Validate the whole installation before writing any of the ten renderers. */
export function applyNextReactPingPatch({
  nextRoot = dirname(require.resolve("next/package.json")),
  checkOnly = false,
} = {}) {
  verifyVersions(nextRoot);
  const plan = manifest.files.map((file) => {
    const path = join(nextRoot, file.path);
    const original = readFileSync(path, "utf8");
    const hash = sha256(original);
    if (hash === file.afterSha256) return { path, source: original, file, needsPatch: false };
    if (hash !== file.beforeSha256 && hash !== file.pingOnlySha256) {
      throw new Error(`Unknown SHA256 for ${file.path}: ${hash}. No files were changed; review the installed Next package.`);
    }
    let source = original;
    if (hash === file.beforeSha256) {
      const replacement = replacements[file.mode];
      requireEqual(source.split(replacement.before).length - 1, 1, `${file.path} ping patch occurrences`);
      source = source.replace(replacement.before, replacement.after);
    }
    requireEqual(sha256(source), file.pingOnlySha256, `${file.path} ping-only SHA256`);
    const hydration = hydrationReplacements[file.mode];
    for (const hunk of ["helper", "call"]) {
      const before = hydration[`${hunk}Before`];
      requireEqual(source.split(before).length - 1, 1, `${file.path} hydration ${hunk} occurrences`);
      source = source.replace(before, hydration[`${hunk}After`]);
    }
    requireEqual(sha256(source), file.afterSha256, `${file.path} patched SHA256`);
    return { path, source, file, needsPatch: true };
  });
  const pending = plan.filter((file) => file.needsPatch);
  if (checkOnly && pending.length) {
    throw new Error(`${pending.length} Next React renderers are unpatched. Run npm run postinstall before building.`);
  }
  for (const file of pending) writeFileSync(file.path, file.source);
  for (const file of plan) {
    requireEqual(sha256(readFileSync(file.path)), file.file.afterSha256, `${file.file.path} installed SHA256`);
  }
  return { nextVersion: manifest.nextVersion, verified: plan.length, patched: pending.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
      throw new Error("Usage: node scripts/patch-next-react-ping.mjs [--check]");
    }
    const result = applyNextReactPingPatch({ checkOnly: args[0] === "--check" });
    console.log(`[next-react-ping] Next ${result.nextVersion}: ${result.verified} renderers verified, ${result.patched} patched.`);
  } catch (error) {
    console.error(`[next-react-ping] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
