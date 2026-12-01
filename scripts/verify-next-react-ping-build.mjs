import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { applyNextReactPingPatch, manifest } from "./patch-next-react-ping.mjs";
import { verifyEmittedHydrationReplay } from "./verify-next-react-hydration-build.mjs";

const require = createRequire(import.meta.url);
const { parse } = require("next/dist/compiled/acorn");
const isFunction = (node) => ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(node.type);
const identifier = (node, name) => node?.type === "Identifier" && (name === undefined || node.name === name);
const literal = (node, value) => node?.type === "Literal" && node.value === value;

function* nodes(root, skipNestedFunctions = false) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object" || typeof node.type !== "string") continue;
    yield node;
    if (skipNestedFunctions && node !== root && isFunction(node)) continue;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);
      else if (value && typeof value === "object" && typeof value.type === "string") pending.push(value);
    }
  }
}

const oneName = (names, label) => {
  const values = [...new Set(names)];
  if (values.length !== 1) throw new Error(`Unrecognized emitted renderer: expected one ${label}, found ${values.length}.`);
  return values[0];
};
const otherIdentifier = (node, match) => {
  if (match(node.left) && identifier(node.right)) return node.right.name;
  if (match(node.right) && identifier(node.left)) return node.left.name;
  return undefined;
};

/** Execute the actual emitted ping function, independent of minified names. */
export function verifyEmittedPingFunction(source, node) {
  const [rootParam, , laneParam] = node.params.map((param) => param.name);
  const body = [...nodes(node, true)];
  const binary = body.filter((item) => item.type === "BinaryExpression");
  const equality = binary.filter((item) => item.operator === "===" || item.operator === "==");
  const bitwiseAnd = binary.filter((item) => item.operator === "&");
  const rootName = oneName(equality.map((item) => otherIdentifier(item, (operand) => identifier(operand, rootParam))).filter(Boolean), "current root");
  const renderLanesName = oneName(bitwiseAnd.map((item) => otherIdentifier(item, (operand) => identifier(operand, laneParam))).filter(Boolean), "render lanes");
  const exitName = oneName(equality.map((item) => otherIdentifier(item, (operand) => literal(operand, 4))).filter(Boolean), "suspended exit status");
  const contextName = oneName(bitwiseAnd.map((item) => otherIdentifier(item, (operand) => literal(operand, 2))).filter(Boolean), "render context");
  const pingName = oneName(body.filter((item) => item.type === "AssignmentExpression" && item.operator === "|=" && identifier(item.left) && identifier(item.right, laneParam)).map((item) => item.left.name), "recorded render-phase lanes");
  const calls = body.filter((item) => item.type === "CallExpression" && identifier(item.callee));
  const freshName = oneName(calls.filter((item) => item.arguments.length === 2 && identifier(item.arguments[0], rootParam) && literal(item.arguments[1], 0)).map((item) => item.callee.name), "stack restart");
  const scheduleName = oneName(calls.filter((item) => item.arguments.length === 1 && identifier(item.arguments[0], rootParam)).map((item) => item.callee.name), "root scheduling");
  const emittedFunction = source.slice(node.start, node.end);
  for (const mode of ["synchronous", "asynchronous", "urgent"]) {
    const lane = mode === "urgent" ? 2 : 2048;
    const wakeable = {};
    const root = { pingCache: new WeakMap([[wakeable, new Set([lane])]]), suspendedLanes: mode === "asynchronous" ? lane : 0, pingedLanes: 0, warmLanes: lane };
    let freshCalls = 0, scheduledCalls = 0;
    const globals = Object.fromEntries(body.filter((item) => identifier(item)).map((item) => [item.name, 0]));
    Object.assign(globals, {
      [rootName]: root,
      [renderLanesName]: lane,
      [exitName]: mode === "urgent" ? 3 : 4,
      [contextName]: mode === "asynchronous" ? 0 : 2,
      [pingName]: 0,
      [freshName]: () => { freshCalls++; },
      [scheduleName]: () => { scheduledCalls++; },
      __verificationRoot: root,
      __verificationWakeable: wakeable,
      __verificationLane: lane,
    });
    const context = createContext(globals, { codeGeneration: { strings: false, wasm: false } });
    runInContext(`(${emittedFunction})(__verificationRoot, __verificationWakeable, __verificationLane)`, context, { timeout: 100 });
    const recorded = context[pingName];
    if (recorded !== (mode === "asynchronous" ? 0 : lane) || freshCalls !== (mode === "asynchronous" ? 1 : 0) || scheduledCalls !== 1 || root.pingCache.has(wakeable) || root.warmLanes !== 0 || root.pingedLanes !== (mode === "asynchronous" ? lane : 0)) {
      throw new Error(`Emitted React renderer failed ${mode} ping recovery; the build may contain a stale dependency cache.`);
    }
  }
}

export function verifyNextReactPingBuild({ buildDirectory = resolve(".next") } = {}) {
  applyNextReactPingPatch({ checkOnly: true });
  const buildId = readFileSync(join(buildDirectory, "BUILD_ID"), "utf8").trim();
  if (!buildId) throw new Error("Missing production build identity.");
  const appManifest = JSON.parse(readFileSync(join(buildDirectory, "app-build-manifest.json"), "utf8"));
  const files = [...new Set(Object.values(appManifest.pages ?? {}).flat())].filter((file) => typeof file === "string" && file.endsWith(".js"));
  if (!files.length) throw new Error("No emitted App Router JavaScript files found.");
  const verified = [];
  for (const file of files) {
    if (!file.startsWith("static/chunks/") || file.split("/").includes("..") || file.includes("\\")) throw new Error(`Unexpected emitted chunk path: ${file}`);
    const source = readFileSync(join(buildDirectory, file), "utf8");
    if (!source.includes(".pingCache") || !source.includes(".suspendedLanes") || !source.includes(".warmLanes")) continue;
    if (!manifest.channels.some((channel) => source.includes(channel.reactVersion))) throw new Error(`Unrecognized React version in ${file}.`);
    const tree = parse(source, { ecmaVersion: "latest", sourceType: "script" });
    const before = verified.length;
    for (const node of nodes(tree)) {
      if (!isFunction(node) || node.params.length !== 3 || !node.params.every((param) => identifier(param))) continue;
      const root = node.params[0].name;
      const properties = new Set([...nodes(node, true)].filter((item) => item.type === "MemberExpression" && identifier(item.object, root) && !item.computed && identifier(item.property)).map((item) => item.property.name));
      if (!["pingCache", "pingedLanes", "suspendedLanes", "warmLanes"].every((property) => properties.has(property))) continue;
      verifyEmittedPingFunction(source, node);
      verified.push({ file, function: node.id?.name ?? "anonymous", hydration: verifyEmittedHydrationReplay(source, tree) });
    }
    if (verified.length === before) throw new Error(`Unrecognized emitted React renderer structure in ${file}.`);
  }
  if (!verified.length) throw new Error("No verifiable App Router React renderer was emitted; refusing an unproven build.");
  return { buildId, verified };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error("Usage: node scripts/verify-next-react-ping-build.mjs");
    const result = verifyNextReactPingBuild();
    console.log(`[next-react-ping] Build ${result.buildId}: ${result.verified.length} emitted App Router renderer(s) passed synchronous/async/urgent recovery and hydration replay.`);
  } catch (error) {
    console.error(`[next-react-ping] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
