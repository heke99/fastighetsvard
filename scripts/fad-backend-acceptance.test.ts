import { expect, it } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { findExistingAccountIdentity } from "@/lib/repositories/account-lookups";
import { finishIntegrationSyncJob, startIntegrationSyncJob } from "@/lib/repositories/integration-records";

const { FAD_FIXTURE_ORG, FAD_FIXTURE_CONNECTION, FAD_FIXTURE_EMAIL_PREFIX, FAD_FIXTURE_OWNER_EMAIL } = process.env;
const local = process.env.NEXT_PUBLIC_SUPABASE_URL
  && new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname === "127.0.0.1";
const acceptance = it.runIf(Boolean(local && FAD_FIXTURE_ORG && FAD_FIXTURE_CONNECTION && FAD_FIXTURE_EMAIL_PREFIX && FAD_FIXTURE_OWNER_EMAIL));

acceptance("checks literal email identities through the real repository", async () => {
  const near = (address: string) => `${FAD_FIXTURE_EMAIL_PREFIX}${address}@example.invalid`;
  await expect(findExistingAccountIdentity(near("Xperson"))).resolves.toEqual({ hasUser: false, hasPerson: true });
  await expect(findExistingAccountIdentity(near("_person"))).resolves.toEqual({ hasUser: false, hasPerson: false });
  await expect(findExistingAccountIdentity(near("%person"))).resolves.toEqual({ hasUser: false, hasPerson: false });
  await expect(findExistingAccountIdentity(` ${FAD_FIXTURE_OWNER_EMAIL!.toUpperCase()} `))
    .resolves.toEqual({ hasUser: true, hasPerson: true });
});

acceptance("keeps successful sync timestamps monotonic through the real repository", async () => {
  const organizationId = FAD_FIXTURE_ORG!;
  const connectionId = FAD_FIXTURE_CONNECTION!;
  const admin = createAdminClient();
  async function readLastSync() {
    const { data, error } = await admin.from("IntegrationConnection")
      .select("lastSyncAt").eq("organizationId", organizationId).eq("id", connectionId).single();
    expect(error).toBeNull();
    return data!.lastSyncAt;
  }
  async function finish(status: string) {
    const job = await startIntegrationSyncJob({ organizationId, connectionId, jobType: "invoices" });
    await expect(finishIntegrationSyncJob({ organizationId, connectionId, jobId: job.id, values: { status } }))
      .resolves.toMatchObject({ status });
  }
  expect(await readLastSync()).toBeNull();
  await finish("COMPLETED");
  const previous = await readLastSync();
  expect(previous).not.toBeNull();
  await finish("FAILED");
  await finish("COMPLETED_WITH_ERRORS");
  expect(await readLastSync()).toEqual(previous);
  const future = "2099-01-01T00:00:00";
  const { error } = await admin.from("IntegrationConnection").update({ lastSyncAt: future })
    .eq("organizationId", organizationId).eq("id", connectionId);
  expect(error).toBeNull();
  await finish("COMPLETED");
  expect(await readLastSync()).toBe(future);
});
