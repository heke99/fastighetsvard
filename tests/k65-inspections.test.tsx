import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import InspectionsPage from "@/app/admin/besiktningar/page";
import { changeInspectionAction } from "@/app/admin/besiktningar/actions";
import { scheduleMoveOutInspectionAction } from "@/app/admin/move-workflow-actions";
import { MoveOutInspections } from "@/components/admin/MoveOutInspections";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), permission: vi.fn(), staff: vi.fn(), refresh: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/auth", () => ({ requireStaff: mocks.staff, requirePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
vi.mock("@/components/admin/ActionForm", () => ({
  ActionForm: ({ children, submitLabel }: { children: React.ReactNode; submitLabel: string }) => <form>{children}<button>{submitLabel}</button></form>,
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("React", React);
  mocks.staff.mockResolvedValue({ organizationId: "test", roleSlugs: ["inspector"], permissions: ["inspections:*"] });
  mocks.permission.mockImplementation(async (resource: string) => {
    if (resource !== "inspections") throw new Error("forbidden");
  });
});
afterEach(() => vi.unstubAllGlobals());

it("K65 visar enbart tilldelad typ och sidindelar via den inloggades session", async () => {
  mocks.rpc.mockResolvedValue({ data: { total: 11, items: [{
    terminationId: "t", version: 3, address: "Gatan 1", unitNumber: "2", city: "Staden",
    inspection: { type: "FINAL", scheduledAt: "2020-06-10T07:00:00", completedAt: null, history: [] },
  }] } });
  const html = renderToStaticMarkup(await InspectionsPage({ searchParams: Promise.resolve({ sida: "2", sidstorlek: "10" }) }));
  expect(mocks.rpc).toHaveBeenCalledWith("current_inspection_work", { p_offset: 10, p_limit: 10 });
  expect(html).toContain("Slutbesiktning");
  expect(html).not.toContain("Förbesiktning");
  expect(html).not.toContain("Spara tilldelning");
  expect(html).toContain("Boka om besiktning");
  expect(html).toContain("Avboka besiktning");
  expect(html).toContain("Besiktningsprotokoll");
});

it("K65 ansvarig kan tilldela vardera typen separat", () => {
  const html = renderToStaticMarkup(<MoveOutInspections terminationId="t" version={3} editable inspections={[]}
    assignments={{ inspectors: [{ id: "staff", email: "inspect@example.invalid" }],
      assignments: [{ type: "FINAL", terminationId: "t", inspectorUserId: "staff", protocolText: null }] }} />);
  expect(html.match(/Spara tilldelning/g)).toHaveLength(2);
  expect(html.match(/value="staff" selected/g)).toHaveLength(1);
});

function command(values: Record<string, string>) {
  const result = new FormData();
  for (const [k,v] of Object.entries({ terminationId: "t", type: "FINAL", version: "3", ...values })) result.set(k,v);
  return result;
}

it("K65 kräver tilldelningsrätt och uttrycklig protokollbekräftelse", async () => {
  for (const form of [command({ intent: "assign", inspectorId: "staff" }), command({ intent: "record", protocol: "Ok" })]) {
    expect((await changeInspectionAction({ status: "idle" }, form)).status).toBe("error");
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValue({ data: { terminationId: "t", type: "FINAL", version: 4 } });
  const form = command({ intent: "record", protocol: "  Ok  ", confirmed: "yes" });
  expect((await changeInspectionAction({ status: "idle" }, form)).status).toBe("success");
  expect(mocks.rpc).toHaveBeenCalledWith("record_assigned_inspection", { p_protocol: "Ok", p_termination_id: "t", p_type: "FINAL", p_expected_version: 3 });
});

it("K65 avbokar via behörigheten för besiktningar och uppdaterar båda arbetsytorna", async () => {
  mocks.rpc.mockResolvedValue({ data: { terminationId: "t", type: "FINAL", version: 4 } });
  const form = command({ assigned: "1", intent: "cancel", confirmCancel: "yes", operationId: crypto.randomUUID() });
  expect((await scheduleMoveOutInspectionAction({ status: "idle" }, form)).status).toBe("success");
  expect(mocks.permission).toHaveBeenCalledWith("inspections", "update");
  expect(mocks.refresh).toHaveBeenCalledWith("/admin/uppsagningar");
  expect(mocks.refresh).toHaveBeenCalledWith("/admin/besiktningar");
});
