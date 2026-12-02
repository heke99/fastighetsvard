import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REQUIRED_JOBS = ["verify", "database", "security", "e2e"];
const SHA = /^[a-f0-9]{40}$/;
const VERSION = /^\d{14}$/;

export function compareReleaseLedger(files, ledgerText) {
  const expected = new Map();
  for (const file of files) {
    const match = /^(\d{14})_(.+)\.sql$/.exec(file);
    if (!match || expected.has(match[1])) throw new Error(`Invalid or duplicate candidate migration: ${file}`);
    expected.set(match[1], match[2]);
  }
  if (!expected.size) throw new Error("Candidate contains no migrations");

  const applied = new Map();
  for (const line of ledgerText.trimEnd().split(/\r?\n/)) {
    const [version, name, extra] = line.split("\t");
    if (!VERSION.test(version) || !name || extra !== undefined || applied.has(version)) {
      throw new Error("Invalid or duplicate production migration row");
    }
    if (!expected.has(version)) throw new Error(`Production has an unexpected migration: ${version}`);
    if (expected.get(version) !== name) throw new Error(`Migration name differs for ${version}`);
    applied.set(version, name);
  }

  const pending = [];
  for (const [version, name] of [...expected].sort(([left], [right]) => left.localeCompare(right))) {
    if (!applied.has(version)) pending.push(`${version}_${name}.sql`);
    else if (pending.length) throw new Error(`Production ledger has a gap before ${version}`);
  }
  return { applied: applied.size, candidate: expected.size, pending };
}

export function verifyReleaseChecks(candidate, run, jobs, phase) {
  if (!SHA.test(candidate) || run.head_sha !== candidate) throw new Error("CI head does not match the candidate SHA");
  if (phase !== "preview" && phase !== "production") throw new Error("Expected preview or production phase");
  if (phase === "production" && (run.event !== "push" || run.head_branch !== "main")) {
    throw new Error("Production requires a push run on main");
  }
  if (run.path !== ".github/workflows/ci.yml") throw new Error("Expected the repository CI workflow");
  if (run.status !== "completed" || run.conclusion !== "success") throw new Error("CI run has not passed");
  const checks = REQUIRED_JOBS.map(name => {
    const matches = jobs.filter(job => job.name === name);
    if (matches.length !== 1 || matches[0].head_sha !== candidate || matches[0].run_id !== run.id ||
        matches[0].status !== "completed" || matches[0].conclusion !== "success") {
      throw new Error(`Missing exact successful CI job: ${name}`);
    }
    return { name, id: matches[0].id };
  });
  return { candidate, phase, run: run.id, checks };
}

function main() {
  const [candidate, phase, runPath, jobsPath, ledgerPath, ...extra] = process.argv.slice(2);
  if (!candidate || !phase || !runPath || !jobsPath || !ledgerPath || extra.length || !SHA.test(candidate)) {
    throw new Error("Usage: node scripts/verify-release-candidate.mjs <full-sha> <preview|production> <run.json> <jobs.json> <ledger.tsv>");
  }
  const run = JSON.parse(readFileSync(runPath, "utf8"));
  const { jobs } = JSON.parse(readFileSync(jobsPath, "utf8"));
  const evidence = verifyReleaseChecks(candidate, run, jobs, phase);
  const files = execFileSync("git", ["ls-tree", "--name-only", `${candidate}:supabase/migrations`], { encoding: "utf8" })
    .trimEnd().split("\n");
  const migrations = compareReleaseLedger(files, readFileSync(ledgerPath, "utf8"));
  if (phase === "production" && migrations.pending.length) throw new Error("Candidate migrations are still pending in production");
  console.log(JSON.stringify({ ...evidence, migrations }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
