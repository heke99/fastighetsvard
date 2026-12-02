import { strict as assert } from "node:assert";
import test from "node:test";
import { compareReleaseLedger, verifyReleaseChecks } from "./verify-release-candidate.mjs";

const files = ["20261201000000_first.sql", "20261201000001_second.sql", "20261201000002_third.sql"];
const first = "20261201000000\tfirst\n";
const candidate = "a".repeat(40);
const run = { id: 8, path: ".github/workflows/ci.yml", head_sha: candidate, event: "push", head_branch: "main", status: "completed", conclusion: "success" };
const jobs = ["verify", "database", "security", "e2e"].map((name, id) => ({
  id, name, head_sha: candidate, run_id: 8, status: "completed", conclusion: "success",
}));

test("returns the exact unapplied suffix of a matching ledger", () => {
  assert.deepEqual(compareReleaseLedger([...files].reverse(), first), {
    applied: 1, candidate: 3, pending: ["20261201000001_second.sql", "20261201000002_third.sql"],
  });
});

test("rejects gaps, drift, extra revisions and duplicate ledger entries", () => {
  assert.throws(() => compareReleaseLedger(files, first + "20261201000002\tthird"), /gap/);
  assert.throws(() => compareReleaseLedger(files, "20261201000000\tunknown"), /differs/);
  assert.throws(() => compareReleaseLedger(files, first + "20261201000003\tunknown"), /unexpected/);
  assert.throws(() => compareReleaseLedger(files, first + first), /duplicate/);
});

test("requires a green run and every green check on the exact candidate", () => {
  assert.equal(verifyReleaseChecks(candidate, run, jobs, "production").checks.length, 4);
  assert.throws(() => verifyReleaseChecks(candidate, { ...run, head_sha: "b".repeat(40) }, jobs, "production"), /head/);
  assert.throws(() => verifyReleaseChecks(candidate, { ...run, conclusion: null }, jobs, "preview"), /passed/);
  assert.throws(() => verifyReleaseChecks(candidate, run, jobs.slice(1), "preview"), /verify/);
  assert.throws(() => verifyReleaseChecks(candidate, run, jobs.map(job => job.name === "e2e" ? { ...job, head_sha: "b".repeat(40) } : job), "preview"), /e2e/);
  assert.throws(() => verifyReleaseChecks(candidate, { ...run, event: "pull_request" }, jobs, "production"), /push run/);
});
