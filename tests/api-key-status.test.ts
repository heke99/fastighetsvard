import { expect, it } from "vitest";
import { apiKeyStatus } from "@/lib/api/key-status";

it("uses an inclusive expiry boundary and distinguishes disabled and revoked keys", () => {
  const expiresAt = "2026-11-28T12:00:00Z";
  const expiry = Date.parse(expiresAt);
  const key = { isActive: true, expiresAt };
  expect(apiKeyStatus(key, expiry - 1)).toBe("active");
  expect(apiKeyStatus(key, expiry)).toBe("expired");
  expect(apiKeyStatus(key, expiry + 1)).toBe("expired");
  expect(apiKeyStatus({ ...key, isActive: false }, expiry)).toBe("disabled");
  expect(apiKeyStatus({ ...key, isActive: false, revokedAt: expiresAt }, expiry)).toBe("revoked");
});
