import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticateApiRequest, touchApiKeyUsage } from "@/lib/api/auth";
import { sha256 } from "@/lib/crypto";
import { withApiAuth } from "@/lib/api/helpers";

const mocks = vi.hoisted(() => ({
  createAdminClient: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  update: vi.fn(),
  is: vi.fn(),
  or: vi.fn(),
  rpc: vi.fn(),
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
  mocks.createAdminClient.mockReturnValue({ from: mocks.from, rpc: mocks.rpc });
  mocks.from.mockReturnValue({ select: mocks.select, update: mocks.update });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle, eq: mocks.eq, is: mocks.is });
  mocks.update.mockReturnValue({ eq: mocks.eq });
  mocks.is.mockReturnValue({ or: mocks.or });
  mocks.or.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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


describe("API usage telemetry", () => {
  const now = new Date("2026-11-30T12:00:00.000Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  it.each(["2026-11-30T11:59:01.000Z", "2026-11-30T11:59:01.000", "2026-11-30T12:59:01.000+01:00"])(
    "skips database work for fresh telemetry timestamp %s regardless of the runtime timezone", async lastUsedAt => {
      await touchApiKeyUsage({ ...apiKey, lastUsedAt });
      expect(mocks.createAdminClient).not.toHaveBeenCalled();
    },
  );

  it.each([null, "2026-11-30T11:58:00.000Z"])("atomically bounds writes for stale usage %s", async lastUsedAt => {
    await touchApiKeyUsage({ ...apiKey, lastUsedAt });
    expect(mocks.update).toHaveBeenCalledWith({ lastUsedAt: now.toISOString() });
    expect(mocks.eq).toHaveBeenCalledWith("id", apiKey.id);
    expect(mocks.eq).toHaveBeenCalledWith("isActive", true);
    expect(mocks.is).toHaveBeenCalledWith("revokedAt", null);
    expect(mocks.or).toHaveBeenCalledWith("lastUsedAt.is.null,lastUsedAt.lt.2026-11-30T11:59:00.000Z");
  });

  it("does not fail a permitted route when the telemetry write fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.maybeSingle.mockResolvedValue({ data: { ...apiKey, scopes: ["units:read"] }, error: null });
    mocks.rpc.mockResolvedValue({ data: { allowed: true }, error: null });
    mocks.or.mockResolvedValue({ error: { code: "42501", message: "private diagnostic payload" } });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const route = withApiAuth("units:read", handler);

    const response = await route(request("Bearer example-key"), { params: Promise.resolve({}) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(handler).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith("API usage telemetry failed", "42501");
    expect(log.mock.calls.flat().join(" ")).not.toContain("private diagnostic payload");
  });

  it("does not fail when telemetry transport throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.or.mockRejectedValue(new Error("private transport diagnostics"));
    await expect(touchApiKeyUsage(apiKey)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("API usage telemetry unavailable");
    expect(log.mock.calls.flat().join(" ")).not.toContain("private transport diagnostics");
  });

  it.each([
    { data: { allowed: false }, error: null, expectedStatus: 429 },
    { data: null, error: { code: "57014" }, expectedStatus: 503 },
  ])("never touches telemetry or executes the handler after quota rejection $expectedStatus", async quota => {
    mocks.maybeSingle.mockResolvedValue({ data: { ...apiKey, scopes: ["units:read"] }, error: null });
    mocks.rpc.mockResolvedValue(quota);
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const response = await withApiAuth("units:read", handler)(request("Bearer example-key"), { params: Promise.resolve({}) });
    expect(response.status).toBe(quota.expectedStatus);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    { changed: { revokedAt: "2026-11-30T11:59:00.000Z" }, status: 401 },
    { changed: { expiresAt: "2026-11-30T11:59:00.000Z" }, status: 401 },
    { changed: { scopes: [] }, status: 403 },
    { changed: { allowedIps: ["192.0.2.1"] }, status: 403 },
  ])("keeps credential and scope restrictions ahead of all quota and telemetry writes", async ({ changed, status }) => {
    mocks.maybeSingle.mockResolvedValue({ data: { ...apiKey, scopes: ["units:read"], ...changed }, error: null });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const response = await withApiAuth("units:read", handler)(request("Bearer example-key"), { params: Promise.resolve({}) });
    expect(response.status).toBe(status);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });
});
