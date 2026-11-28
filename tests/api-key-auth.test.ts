import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticateApiRequest } from "@/lib/api/auth";
import { sha256 } from "@/lib/crypto";

const mocks = vi.hoisted(() => ({
  createAdminClient: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));

const apiKey = {
  id: "key-1",
  organizationId: "org-1",
  isActive: true,
  expiresAt: null,
  revokedAt: null,
  lastUsedAt: null,
  allowedIps: [],
  scopes: [],
};

function request(authorization?: string) {
  return new NextRequest("https://example.test/api/v1/customers", {
    headers: authorization ? { authorization } : undefined,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createAdminClient.mockReturnValue({ from: mocks.from });
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
});

describe("API key authentication database work", () => {
  it.each([undefined, "Bearer ", "Basic abc"])("rejects %s before contacting the database", async authorization => {
    await expect(authenticateApiRequest(request(authorization))).rejects.toMatchObject({
      status: 401, code: "unauthenticated",
    });
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("looks up the digest without selecting it and honors revocation on the next request", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: apiKey, error: null })
      .mockResolvedValueOnce({ data: { ...apiKey, revokedAt: "2026-11-28T12:00:00Z" }, error: null });

    await expect(authenticateApiRequest(request("Bearer example-key"))).resolves.toMatchObject({
      organizationId: "org-1",
    });
    await expect(authenticateApiRequest(request("Bearer example-key"))).rejects.toMatchObject({
      status: 401, code: "invalid_api_key",
    });
    expect(mocks.from).toHaveBeenCalledTimes(2);
    expect(mocks.from).toHaveBeenCalledWith("ApiKey");
    expect(mocks.eq).toHaveBeenCalledWith("keyHash", sha256("example-key"));
    expect(mocks.select.mock.calls[0][0].split(",")).not.toContain("keyHash");
  });
});
