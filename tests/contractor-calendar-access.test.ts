import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  loginHref: vi.fn(),
  readCalendar: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUserSession: mocks.session,
  loginHrefForRequest: mocks.loginHref,
}));
vi.mock("@/lib/repositories/contractor-calendar", () => ({
  getContractorCalendar: mocks.readCalendar,
}));
vi.mock("next/navigation", () => ({
  redirect(destination: string): never { throw new Error(destination); },
}));

import CalendarPage from "@/app/entreprenor/kalender/page";

const page = () => CalendarPage({ searchParams: Promise.resolve({ manad: "2026-12", dag: "2026-12-10" }) });
const user = { roleSlugs: ["contractor"], organizationId: "organization", supplierId: "supplier" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("React", React);
  mocks.readCalendar.mockResolvedValue({ items: [], total: 0, days: {} });
});

afterEach(() => vi.unstubAllGlobals());

describe("contractor calendar checks the workspace before querying orders", () => {
  it("preserves the requested month for a signed-out visitor", async () => {
    const login = "/logga-in?next=%2Fentreprenor%2Fkalender%3Fmanad%3D2026-12";
    mocks.session.mockResolvedValue({ status: "unauthenticated", user: null });
    mocks.loginHref.mockResolvedValue(login);
    await expect(page()).rejects.toThrow(login);
    expect(mocks.loginHref).toHaveBeenCalledWith("/entreprenor");
    expect(mocks.readCalendar).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...user, roleSlugs: ["superadmin"] }, "/admin"],
    [{ ...user, roleSlugs: [] }, "/mina-sidor"],
    [{ ...user, supplierId: null }, "/?kontofel=entreprenor-saknar-leverantor"],
    [{ ...user, organizationId: null }, "/?kontofel=entreprenor-saknar-leverantor"],
  ] as const)("routes another role or an unlinked account away from the order query", async (account, destination) => {
    mocks.session.mockResolvedValue({ status: "authenticated", user: account });
    await expect(page()).rejects.toThrow(destination);
    expect(mocks.readCalendar).not.toHaveBeenCalled();
  });

  it("handles a session service outage before requesting orders", async () => {
    mocks.session.mockResolvedValue({ status: "unavailable", user: null });
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.loginHref).not.toHaveBeenCalled();
    expect(mocks.readCalendar).not.toHaveBeenCalled();
  });

  it("loads the requested month and day for a linked contractor", async () => {
    mocks.session.mockResolvedValue({ status: "authenticated", user });
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.readCalendar).toHaveBeenCalledExactlyOnceWith("2026-12", "2026-12-10", 1);
  });
});
