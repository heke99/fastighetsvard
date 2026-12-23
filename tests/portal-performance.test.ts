import { listMyContracts } from "@/lib/repositories/portal-records";
import { renderPortal } from "./render-portal";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getMySigningStatuses } from "@/lib/repositories/portal-signing-status";
import PortalLayout from "@/app/(portal)/mina-sidor/layout";
import PortalOverviewPage from "@/app/(portal)/mina-sidor/page";
import { renderToReadableStream } from "react-dom/server";

const mocks = vi.hoisted(() => ({
  cache: new Map<() => unknown, unknown>(),
  from: vi.fn(), rpc: vi.fn(), tenancy: vi.fn(),
  user: { personId: "person", organizationId: "org", roleSlugs: ["tenant"], person: { firstName: "Test" } },
}));

// Vitest uses the client React build. Model one server render per test for
// the parameterless React.cache inbox read shared by layout and overview.
vi.mock("react", async importOriginal => ({
  ...await importOriginal<typeof import("react")>(),
  cache: (fn: () => unknown) => {
    return () => {
      if (!mocks.cache.has(fn)) mocks.cache.set(fn, fn());
      return mocks.cache.get(fn);
    };
  },
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUserSession: async () => ({ status: "authenticated", user: mocks.user }),
  getCurrentUser: async () => mocks.user,
}));
vi.mock("@/lib/repositories/public-catalog", () => ({ getCurrentActiveTenancy: mocks.tenancy }));
vi.mock("@/lib/repositories/contract-signing-source", () => ({ getCurrentSigningSource: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/components/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/SiteFooter", () => ({ SiteFooter: () => null }));
vi.mock("@/components/EmergencyContact", () => ({ EmergencyContact: () => null }));
vi.mock("@/app/(portal)/mina-sidor/PortalNav", () => ({ PortalNav: ({ unreadCount }: { unreadCount: number }) => "Inbox: " + unreadCount }));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({ supportEmail: "support@example.test" }) }));

function query(table: string) {
  const count = { Message: 9, Notification: 8, Invoice: 7, MaintenanceRequest: 6 }[table] ?? 0;
  const data = table === "Notification" ? [{ id: "n", title: "Notis", body: "Test" }] : [];
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, count, error: null }).then(resolve),
  };
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.resetAllMocks();
  mocks.cache.clear();
  mocks.from.mockImplementation(query);
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  mocks.tenancy.mockResolvedValue({ id: "tenancy" });
});
afterEach(() => vi.unstubAllGlobals());

it("shares scoped unread totals and reads each bounded preview with its exact total", async () => {
  const [layout, overview] = await Promise.all([PortalLayout({ children: null }), PortalOverviewPage()]);
  const html = await renderPortal(overview);
  expect(await renderPortal(layout)).toContain("Inbox: 17");
  expect(html).toContain("9 olästa");
  expect(html).toContain("8 olästa");
  expect(html).toContain("Notis");
  expect(html).toContain("7 st");
  expect(html).toContain("6 st");
  const queries = (table: string) => mocks.from.mock.calls.flatMap(([name], index) =>
    name === table ? [mocks.from.mock.results[index].value as ReturnType<typeof query>] : []);
  expect(mocks.from.mock.calls.map(([name]) => name).sort()).toEqual([
    "Favorite", "Invoice", "MaintenanceRequest", "Message", "Notification", "Notification", "SavedSearch",
  ]);
  for (const q of [...queries("Message"), ...queries("Notification")]) {
    expect(q.eq).toHaveBeenCalledWith("organizationId", "org");
    expect(q.is).toHaveBeenCalledWith("readAt", null);
  }
  expect(queries("Message")[0].eq).toHaveBeenCalledWith("recipientPersonId", "person");
  for (const q of queries("Notification")) expect(q.eq).toHaveBeenCalledWith("personId", "person");
  for (const [table, limit] of [["Invoice", 5], ["MaintenanceRequest", 3]] as const) {
    const [q] = queries(table);
    expect(q.eq).toHaveBeenCalledWith("personId", "person");
    expect(q.select).toHaveBeenCalledWith(expect.any(String), { count: "exact" });
    expect(q.limit).toHaveBeenCalledWith(limit);
  }
  expect(queries("Invoice")[0].in).toHaveBeenCalledWith("status", expect.arrayContaining(["COLLECTION"]));
  expect(queries("Invoice")[0].eq).toHaveBeenCalledWith("hasOpenDebit", true);
  expect(queries("MaintenanceRequest")[0].not).toHaveBeenCalledWith("status", "in", "(CLOSED,REJECTED)");
});

it("streams tenant actions while the contract catalog is still pending", async () => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === "current_person_contract_catalog") await waiting;
    return { data: [], error: null };
  });
  const stream = await renderToReadableStream(await PortalOverviewPage());
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let first = "";
  try {
    while (!first.includes("Gör felanmälan")) {
      const { done, value } = await reader.read();
      if (done) break;
      first += decoder.decode(value, { stream: true });
    }
    expect(first).toContain("Gör felanmälan");
    expect(first).not.toContain("Pågående ansökningar");
  } finally {
    release();
  }
  let rest = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
  }
  expect(rest).toContain("Pågående ansökningar");
}, 5000);

it("batches distinct signing ids and retains unavailable vs missing sources", async () => {
  const ids = Array.from({ length: 101 }, (_, index) => String(index));
  mocks.rpc.mockResolvedValueOnce({ data: [{ contractId: "5", canSign: false }], error: null })
    .mockResolvedValueOnce({ data: [{ contractId: "100", canSign: true }], error: null });
  await getMySigningStatuses([]);
  const statuses = await getMySigningStatuses([...ids, "5"]);
  expect(mocks.rpc.mock.calls).toEqual([
    ["current_contract_signing_statuses", { p_contract_ids: ids.slice(0, 100) }],
    ["current_contract_signing_statuses", { p_contract_ids: ["100"] }],
  ]);
  expect(statuses.get("5")).toEqual({ canSign: false });
  expect(statuses.get("100")).toEqual({ canSign: true });
  expect(statuses.has("4")).toBe(false);
});

it("retries a transient read once and surfaces permission failures", async () => {
  mocks.rpc.mockResolvedValueOnce({ status: 503, error: { code: "" } })
    .mockResolvedValueOnce({ data: [], error: null })
    .mockResolvedValueOnce({ status: 403, error: { code: "42501" } });
  await expect(getMySigningStatuses(["a"])).resolves.toEqual(new Map());
  await expect(getMySigningStatuses(["b"])).rejects.toThrow("Avtalsversionerna kunde inte hämtas.");
  expect(mocks.rpc).toHaveBeenCalledTimes(3);
});

it.each([0, 502, 503, 504])("recovers a temporary contract catalog failure (%i) with the same session and filters", async status => {
  mocks.rpc.mockResolvedValueOnce({ status, error: { message: "Temporary failure" } })
    .mockResolvedValueOnce({ status: 200, data: [{ payload: { id: "c" } }], error: null });
  const result = await listMyContracts({ statuses: ["ACTIVE"], roles: ["TENANT"] });
  expect(result).toEqual([{ id: "c" }]);
  const call = ["current_person_contract_catalog", { p_contract_id: null, p_statuses: ["ACTIVE"], p_roles: ["TENANT"] }];
  expect(mocks.rpc.mock.calls).toEqual([call, call]);
});

it("never retries a catalog denial or substitutes an empty list after two gateway errors", async () => {
  mocks.rpc.mockResolvedValueOnce({ status: 403, error: { code: "42501" } })
    .mockResolvedValue({ status: 502, error: { message: "Gateway" } });
  await expect(listMyContracts()).rejects.toThrow("42501");
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  await expect(listMyContracts()).rejects.toThrow("502");
  expect(mocks.rpc).toHaveBeenCalledTimes(3);
});

it("does not restart an aborted contract read", async () => {
  mocks.rpc.mockResolvedValue({ status: 0, error: { message: "AbortError: cancelled" } });
  await expect(listMyContracts()).rejects.toThrow("Avtal");
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
});

it("streams the page while an applicant's menu checks historical contracts", async () => {
  mocks.tenancy.mockResolvedValue(null);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  mocks.rpc.mockImplementation(async () => { await waiting; return { data: [], error: null }; });
  const layout = await PortalLayout({ children: "Page content" });
  const reader = (await renderToReadableStream(layout)).getReader();
  const decoder = new TextDecoder();
  let html = "";
  try {
    while (!html.includes("Page content")) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    expect(html).toContain("Page content");
    expect(html).toContain("Hämtar menyn");
    expect(html).not.toContain("Inbox: 17");
  } finally { release(); }
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    html += decoder.decode(value, { stream: true });
  }
  expect(html).toContain("Inbox: 17");
  expect(mocks.rpc).toHaveBeenCalledWith("current_person_contract_catalog", {
    p_contract_id: null, p_statuses: ["SIGNED", "ACTIVE", "TERMINATED", "ENDED"], p_roles: ["TENANT", "CO_TENANT"],
  });
});
