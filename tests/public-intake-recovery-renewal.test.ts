import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recoverGuestIntake, renewGuestIntakeRecoveryProof } from "@/app/(public)/intake-actions";
import { issueIntakeRecoveryProof } from "@/lib/public-intake-recovery";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({ brandSlug: "synthetic-brand" }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => mocks }));
vi.mock("@/lib/auth", () => ({ getClientIp: async () => "127.0.0.1" }));

const operationId = "7f96dc02-97a8-42ad-9bd2-1f65900eb399";
const initialDate = new Date("2026-12-01T10:00:00Z");
type Query = { data: unknown; error: unknown };

function prepareReads(results: Record<string, Query>) {
  const filters = vi.fn();
  mocks.from.mockImplementation((table: string) => {
    const query = {
      select: () => query,
      eq: (field: string, value: string) => { filters(table, field, value); return query; },
      maybeSingle: async () => results[table],
    };
    return query;
  });
  return filters;
}

const activeBrand = { data: { id: "brand", organizationId: "org" }, error: null };

beforeEach(() => {
  mocks.from.mockReset();
  mocks.rpc.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(initialDate);
  vi.stubEnv("APP_ENCRYPTION_KEY", "a".repeat(64));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("public intake proof renewal", () => {
  it.each(["maintenance", "interest"] as const)("renews the unsent %s without changing its operation", async kind => {
    const old = issueIntakeRecoveryProof(kind, "synthetic-brand", operationId)!;
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    const results: Record<string, Query> = { Brand: activeBrand, PublicIntake: { data: null, error: null } };
    const filters = prepareReads(results);

    expect(await recoverGuestIntake(kind, operationId, old)).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
    const renewed = await renewGuestIntakeRecoveryProof(kind, operationId, old);
    expect(renewed).toMatch(/^\d{13}\.[\da-f]{64}$/);
    expect(renewed).not.toEqual(old);
    expect(filters.mock.calls).toEqual(expect.arrayContaining([
      ["Brand", "slug", "synthetic-brand"], ["Brand", "status", "ACTIVE"],
      ["PublicIntake", "brandId", "brand"], ["PublicIntake", "organizationId", "org"],
      ["PublicIntake", "kind", kind], ["PublicIntake", "operationId", operationId],
    ]));

    results.PublicIntake = { data: { id: "intake", maintenanceRequestId: "case" }, error: null };
    results.MaintenanceRequest = { data: { requestNumber: 123 }, error: null };
    expect(await recoverGuestIntake(kind, operationId, renewed!)).toMatchObject({
      status: "saved", reference: kind === "maintenance" ? "123" : "intake",
    });
    expect(await renewGuestIntakeRecoveryProof(kind, operationId, old)).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects unrelated, tampered, and invalid proof scopes without reading data", async () => {
    const proof = issueIntakeRecoveryProof("maintenance", "synthetic-brand", operationId)!;
    const otherBrand = issueIntakeRecoveryProof("maintenance", "other-brand", operationId)!;
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    expect(await renewGuestIntakeRecoveryProof("interest", operationId, proof)).toBeNull();
    expect(await renewGuestIntakeRecoveryProof("maintenance", operationId, otherBrand)).toBeNull();
    expect(await renewGuestIntakeRecoveryProof("maintenance", "6e78abf8-3352-4c6a-9c4a-ec091bd99a29", proof)).toBeNull();
    expect(await renewGuestIntakeRecoveryProof("maintenance", operationId, proof.slice(0, -1) + (proof.endsWith("0") ? "1" : "0"))).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("does not renew if the scoped read fails", async () => {
    const proof = issueIntakeRecoveryProof("maintenance", "synthetic-brand", operationId)!;
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    prepareReads({ Brand: activeBrand, PublicIntake: { data: null, error: { code: "08006" } } });
    expect(await renewGuestIntakeRecoveryProof("maintenance", operationId, proof)).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
