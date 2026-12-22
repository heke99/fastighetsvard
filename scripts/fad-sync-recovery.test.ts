import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { appendSyncPage, claimSyncJob, enqueueSyncJob, pendingSyncItems, readSyncJob } from "@/lib/repositories/sync-jobs";
import { processIntegrationSyncQueue } from "@/lib/integrations/sync-worker";
import { matchCustomer, syncCustomerRecord } from "@/lib/integrations/sync";
import { withSyncWork } from "@/lib/integrations/sync-work";

const { FAD_FIXTURE_ORG, FAD_FIXTURE_OWNER_EMAIL } = process.env;
const local = process.env.NEXT_PUBLIC_SUPABASE_URL && new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname === "127.0.0.1";
const acceptance = it.runIf(Boolean(local && FAD_FIXTURE_ORG && FAD_FIXTURE_OWNER_EMAIL));

acceptance("recovers 500 real provider rows after a lost acknowledgement and concurrent start/claim requests", async () => {
  const admin = createAdminClient();
  const organizationId = FAD_FIXTURE_ORG!;
  const connectionId = randomUUID();
  const prefix = `recovery-${randomUUID().slice(0, 12)}`;
  const customers = Array.from({ length: 500 }, (_, index) => ({
    externalId: `${prefix}-${index}`, name: `Synthetic ${index}`, orgNumber: `${prefix}-org-${index}`,
  }));
  const actor = await admin.from("User").select("id,personId").eq("organizationId", organizationId).eq("email", FAD_FIXTURE_OWNER_EMAIL!).single();
  expect(actor.error).toBeNull();
  expect(actor.data?.personId).toBeTruthy();
  // An unrecognized provider ID must never attach to the owner via email.
  expect(await matchCustomer(organizationId, "mock", {
    externalId: prefix + "-unrecognized", name: "Synthetic", email: FAD_FIXTURE_OWNER_EMAIL!,
  })).toMatchObject({ certain: false, personId: null });
  // Keep the application role unable to insert arbitrary Person rows.
  // Synthetic organizations have one unambiguous company number per row.
  const project = readFileSync("supabase/config.toml", "utf8").match(/^project_id = "(faddebo-ci-\d+-\d+-e2e)"$/m)?.[1];
  if (!project) throw new Error("Use the isolated disposable CI database");
  const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
  execFileSync("docker", ["exec", "-i", `supabase_db_${project}`, "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1"], {
    input: `INSERT INTO public."Person" (id,"organizationId","firstName","lastName","isCompany","companyName","orgNumber")
      SELECT ${quote(prefix)} || '-person-' || i, ${quote(organizationId)}, 'Synthetic', i::text,
        true, 'Synthetic ' || i, ${quote(prefix)} || '-org-' || i FROM generate_series(0,499) i;`,
    timeout: 15000,
  });
  const created = await admin.from("IntegrationConnection").insert({
    id: connectionId, organizationId, provider: "mock", name: "CI durable sync recovery", settings: { customers },
  });
  expect(created.error).toBeNull();

  const started = performance.now();
  const requests = await Promise.all(Array.from({ length: 5 }, () => enqueueSyncJob(organizationId, connectionId, "customers", actor.data!.id)));
  expect(new Set(requests.map(job => job.id)).size).toBe(1);
  expect(requests.filter(job => !job.alreadyQueued)).toHaveLength(1);
  const jobId = requests[0].id;
  const claims = await Promise.all([claimSyncJob(organizationId, jobId), claimSyncJob(organizationId, jobId)]);
  expect(claims.filter(Boolean)).toHaveLength(1);
  const abandoned = claims.find(Boolean)!;
  await appendSyncPage(abandoned, "customers", null, "50", customers.slice(0, 50));
  const first = (await pendingSyncItems(abandoned, 1))[0];
  const source = customers.find(customer => customer.externalId === first.externalId)!;
  // The actual canonical mapping committed but the process dies before the
  // row-completion acknowledgement. A new worker must replay this receipt.
  await withSyncWork({ jobId, claimToken: abandoned.claimToken, itemId: first.id },
    () => syncCustomerRecord(organizationId, "mock", source, jobId));
  const expired = await admin.from("IntegrationSyncJob").update({ leaseUntil: new Date(Date.now() - 1000).toISOString() })
    .eq("organizationId", organizationId).eq("id", jobId);
  expect(expired.error).toBeNull();
  const durations: number[] = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    const before = performance.now();
    const result = await processIntegrationSyncQueue({ organizationId, jobId, maxJobs: 1, budgetMs: 2000 });
    durations.push(Math.round(performance.now() - before));
    expect(result.failed).toBe(0);
    if ((await readSyncJob(organizationId, jobId)).status === "COMPLETED") break;
  }
  const completed = await readSyncJob(organizationId, jobId);
  expect(completed).toMatchObject({ status: "COMPLETED", itemsTotal: 500, itemsProcessed: 500, itemsUpdated: 500, itemsFailed: 0 });
  const references = await admin.from("ExternalReference").select("id,externalId,personId", { count: "exact" })
    .eq("organizationId", organizationId).eq("externalSystem", "mock").eq("entityType", "customer").like("externalId", `${prefix}-%`);
  expect(references.error).toBeNull();
  expect(references.count).toBe(500);
  expect(new Map(references.data?.map(row => [row.externalId, row.personId]))).toEqual(
    new Map(customers.map((customer, i) => [customer.externalId, `${prefix}-person-${i}`]))
  );
  const rows = await admin.from("IntegrationSyncItem").select("id,state,payload,receipts").eq("organizationId", organizationId).eq("jobId", jobId);
  expect(rows.error).toBeNull();
  expect(rows.data).toHaveLength(500);
  expect(rows.data?.every(row => row.state === "DONE" && row.payload === null && Object.keys(row.receipts).length === 1)).toBe(true);
  expect(await claimSyncJob(organizationId, jobId)).toBeNull();
  console.info(JSON.stringify({ event: "fad246.synthetic_provider_recovery", sourceRows: 500, parallelEnqueues: 5,
    parallelClaims: 2, distinctJobs: 1, workerPasses: durations.length, workerPassDurationMs: durations,
    elapsedMs: Math.round(performance.now() - started), persistedRows: rows.data?.length, externalReferences: references.count }));
}, 180000);
