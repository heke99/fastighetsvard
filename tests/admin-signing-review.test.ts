import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps the signing review and deadline available for partially signed contracts", () => {
  const list = readFileSync("src/app/admin/avtal/page.tsx", "utf8");
  const detail = readFileSync("src/app/admin/avtal/[id]/signering/page.tsx", "utf8");
  const repository = readFileSync("src/lib/repositories/contract-signing-source.ts", "utf8");
  expect(list).toMatch(/canApprove && \[[^\]]*"PARTIALLY_SIGNED"/);
  expect(detail).toContain('requirePermission("contracts", "approve", { onUnavailable: "throw" })');
  expect(detail).toContain("Signeringsfristen har passerat");
  expect(repository).toContain('.eq("organizationId", organizationId).eq("contractId", contractId).eq("contractVersionId", versionId)');
});
