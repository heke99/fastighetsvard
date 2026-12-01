import { createContext, runInContext } from "node:vm";

const isFunction = node => ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(node?.type);
const identifier = (node, name) => node?.type === "Identifier" && (name === undefined || node.name === name);
const member = (node, name) => node?.type === "MemberExpression" && !node.computed && identifier(node.property, name);
const trueValue = node => node?.type === "Literal" && node.value === true || node?.type === "UnaryExpression" && node.operator === "!" && node.argument.type === "Literal" && node.argument.value === 0;

function* nodes(root, skipNested = false) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object" || typeof node.type !== "string") continue;
    yield node;
    if (skipNested && node !== root && isFunction(node)) continue;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);
      else if (value && typeof value === "object" && typeof value.type === "string") pending.push(value);
    }
  }
}

function exactlyOne(values, label) {
  const unique = [...new Set(values)];
  if (unique.length !== 1) throw new Error(`Unrecognized emitted hydration replay: expected one ${label}, found ${unique.length}.`);
  return unique[0];
}

/** Prove that the actual emitted HostComponent replay calls the upstream cursor
 * restore, even after SWC renames local identifiers. Installation hashes alone
 * cannot detect a stale node_modules webpack cache in the shipped chunk. */
export function verifyEmittedHydrationReplay(source, tree) {
  const functions = [...nodes(tree)].filter(isFunction);
  const replays = functions.flatMap(fn => {
    if (fn.params.length !== 1 || !identifier(fn.params[0])) return [];
    const properties = new Set([...nodes(fn, true)].filter(node => node.type === "MemberExpression" && !node.computed).map(node => node.property.name));
    if (!["alternate", "pendingProps", "memoizedProps"].every(name => properties.has(name))) return [];
    return [...nodes(fn, true)].filter(node => node.type === "SwitchStatement" && member(node.discriminant, "tag") && identifier(node.discriminant.object)
      && [0, 15, 11, 5].every(tag => node.cases.some(branch => branch.test?.type === "Literal" && branch.test.value === tag)))
      .map(statement => ({ fn, statement }));
  });
  if (replays.length !== 1) throw new Error(`Unrecognized emitted hydration replay: found ${replays.length} replay functions.`);
  const { fn, statement } = replays[0];
  const branch = statement.cases.find(item => item.test?.value === 5);
  const branchBody = branch.consequent.map(node => source.slice(node.start, node.end)).join("\n");
  const branchNodes = [...nodes(branch)];
  const calls = branchNodes.filter(node => node.type === "CallExpression").sort((a, b) => a.start - b.start);
  const helperShape = node => node.params.length === 1
    && [...nodes(node, true)].some(item => item.type === "AssignmentExpression" && identifier(item.left) && member(item.right, "stateNode"));
  const helpers = calls.flatMap(call => isFunction(call.callee) && helperShape(call.callee) ? [call.callee]
    : identifier(call.callee) ? functions.filter(node => node.type === "FunctionDeclaration" && node.id?.name === call.callee.name && helperShape(node)) : []);
  const helper = exactlyOne(helpers, "cursor restore helper");
  if (!identifier(helper.params[0])) throw new Error("Unrecognized emitted hydration replay parameter.");
  const fiberName = helper.params[0].name;
  const body = [...nodes(helper, true)];
  const parentName = exactlyOne(body.filter(node => node.type === "BinaryExpression" && ["===", "!==", "==", "!="].includes(node.operator))
    .map(node => identifier(node.left, fiberName) && identifier(node.right) ? node.right.name : identifier(node.right, fiberName) && identifier(node.left) ? node.left.name : undefined).filter(Boolean), "hydration parent");
  const cursorName = exactlyOne(body.filter(node => node.type === "AssignmentExpression" && identifier(node.left) && member(node.right, "stateNode") && identifier(node.right.object, fiberName)).map(node => node.left.name), "hydration cursor");
  const hydratingName = exactlyOne(body.filter(node => node.type === "AssignmentExpression" && identifier(node.left) && trueValue(node.right)).map(node => node.left.name), "hydration flag");
  const popName = exactlyOne(body.filter(node => node.type === "CallExpression" && identifier(node.callee) && node.arguments.length === 1 && identifier(node.arguments[0], fiberName)).map(node => node.callee.name), "parent restore");
  const helperCalls = calls.filter(call => helper.type === "FunctionDeclaration" ? identifier(call.callee, helper.id.name) : call.callee === helper);
  if (helperCalls.length !== 1 || helperCalls[0].arguments.length !== 1 || !identifier(helperCalls[0].arguments[0], statement.discriminant.object.name)) {
    throw new Error("Emitted hydration restore is not wired to the replayed host fiber.");
  }
  for (const other of statement.cases.filter(item => item !== branch)) {
    if (helper.type === "FunctionDeclaration" && [...nodes(other)].some(node => node.type === "CallExpression" && identifier(node.callee, helper.id.name))) {
      throw new Error("Emitted hydration restore changed another fiber replay branch.");
    }
  }
  const helperSource = helper.type === "FunctionDeclaration" ? source.slice(helper.start, helper.end) : "";
  for (const scenario of ["hydrating", "insertion", "different-parent", "missing-node"]) {
    const parent = {}, node = {}, child = {};
    const fiber = { tag: 5, stateNode: scenario === "missing-node" ? null : node, return: parent };
    let popped = 0;
    const globals = Object.fromEntries([...body, ...branchNodes].filter(item => identifier(item)).map(item => [item.name, 0]));
    Object.assign(globals, Object.fromEntries(calls.filter(call => identifier(call.callee)).map(call => [call.callee.name, () => {}])), {
      [parentName]: scenario === "different-parent" ? parent : fiber,
      [cursorName]: child,
      [hydratingName]: scenario !== "insertion",
      [popName]: actual => { if (actual !== fiber) throw new Error("Wrong replay fiber"); popped++; },
      __verificationFiber: fiber,
    });
    const context = createContext(globals, { codeGeneration: { strings: false, wasm: false } });
    runInContext(`${helperSource}\n(function(${statement.discriminant.object.name}) { ${branchBody} })(__verificationFiber)`, context, { timeout: 100 });
    const expectedCursor = scenario === "hydrating" ? node : child;
    if (context[cursorName] !== expectedCursor || context[hydratingName] !== true || popped !== (scenario === "different-parent" ? 0 : 1)) {
      throw new Error(`Emitted React renderer failed ${scenario} hydration replay; the build may contain a stale dependency cache.`);
    }
  }
  return { function: fn.id?.name ?? "anonymous", helper: helper.id?.name ?? "inline" };
}
