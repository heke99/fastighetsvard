import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getCurrentUser, requirePermission, requireStaff, type CurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { markVisibleMaintenanceCommunication, setMaintenanceServiceDueDateAction } from "@/app/admin/felanmalan/state-actions";
import { parseMaintenanceDueDate, parseMaintenanceDueFilter, maintenanceDueLabel, maintenanceCalendarDay, maintenanceDueStateAt } from "@/lib/maintenance-staff-state";
import { getMaintenanceWorkspaceHistory } from "@/lib/repositories/maintenance-workspace";
import { listAdminMaintenance } from "@/lib/repositories/admin-records";
import { MaintenanceReadObserver } from "@/components/admin/MaintenanceReadObserver";
import { MaintenanceServiceDueForm } from "@/components/admin/MaintenanceServiceDueForm";

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn(), requirePermission: vi.fn(), requireStaff: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const staff: CurrentUser = { id: "staff-a", email: "staff@example.invalid", organizationId: "org-a", personId: null, supplierId: null,
  permissions: ["maintenance:read", "maintenance:update"], roleSlugs: ["property-manager"], roleNames: [], person: null };
const rpc = vi.fn();
type Row = Record<string, any>;
function database(tables: Record<string, Row[]> = {}) {
  const calls: { table: string; columns: string; filters: [string, string, unknown][]; range?: number[] }[] = [];
  const from = vi.fn((table: string) => {
    const call: typeof calls[number] = { table, columns: "", filters: [] };
    calls.push(call);
    let single = false;
    const query = {
      select: (columns: string) => { call.columns = columns; return query; },
      eq: (key: string, value: unknown) => { call.filters.push(["eq", key, value]); return query; },
      is: (key: string, value: unknown) => { call.filters.push(["eq", key, value]); return query; },
      in: (key: string, value: unknown[]) => { call.filters.push(["in", key, value]); return query; },
      gt: (key: string, value: string) => { call.filters.push(["gt", key, value]); return query; },
      order: () => query, limit: () => query,
      range: (start: number, end: number) => { call.range = [start, end]; return query; },
      maybeSingle: () => { single = true; return query; },
      then: (resolve: (value: unknown) => unknown) => {
        const matching = (tables[table] ?? []).filter(row => call.filters.every(([op, key, value]) => op === "eq" ? row[key] === value : op === "in" ? (value as unknown[]).includes(row[key]) : row[key] > (value as string)));
        const rows = call.range ? matching.slice(call.range[0], call.range[1] + 1) : matching;
        const selected = rows.map(row => Object.fromEntries(call.columns.split(",").filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]])));
        return Promise.resolve({ data: single ? selected[0] ?? null : selected, error: null, count: matching.length }).then(resolve);
      },
    };
    return query;
  });
  vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>);
  return calls;
}
const form = (values: Record<string, string>) => { const data = new FormData(); Object.entries(values).forEach(([key, value]) => data.set(key, value)); return data; };
const dueForm = (values: Record<string, string> = {}) => form({ requestId: "request-a", serviceDueDate: "2028-02-29", expectedVersion: "2", ...values });

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockReset();
  vi.stubGlobal("React", React);
  vi.mocked(getCurrentUser).mockResolvedValue(staff);
  vi.mocked(requireStaff).mockResolvedValue(staff);
  vi.mocked(requirePermission).mockResolvedValue(staff);
  vi.mocked(createServerSupabaseClient).mockResolvedValue({ rpc } as unknown as Awaited<ReturnType<typeof createServerSupabaseClient>>);
  rpc.mockImplementation(async (name, args) => ({ data: name === "acknowledge_current_staff_maintenance" ? 1 : name === "current_staff_maintenance_queue"
    ? { items: [], total: 0 } : { serviceDueDate: args.p_due_date, serviceDueVersion: args.p_expected_version + 1 }, error: null }));
  database();
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("manual service target", () => {
  it.each(["2027-02-30", "2027-02-29", "2026-13-01", "2026-00-01", "0000-01-01", "2026-1-1", "2026-01-01T12:00:00Z", "today"])("rejects a non-calendar input (%s)", value => {
    expect(parseMaintenanceDueDate(value)).toBeUndefined();
  });
  it("keeps a leap day and explicit removal independent of browser time zones", () => {
    expect(parseMaintenanceDueDate("2028-02-29")).toBe("2028-02-29");
    expect(parseMaintenanceDueDate("")).toBeNull();
    expect(parseMaintenanceDueDate(null)).toBeUndefined();
  });
  it("sets only the selected date and submitted version through the session-bound command", async () => {
    const result = await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm({ organizationId: "other-org", actorUserId: "other-staff", priority: "URGENT" }));
    expect(result).toMatchObject({ status: "success", serviceDueDate: "2028-02-29", serviceDueVersion: 3 });
    expect(requirePermission).toHaveBeenCalledWith("maintenance", "update");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("set_current_staff_maintenance_due_date", { p_request_id: "request-a", p_due_date: "2028-02-29", p_expected_version: 2 });
  });
  it("removes a deadline explicitly without substituting a default date", async () => {
    const result = await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm({ serviceDueDate: "" }));
    expect(result).toMatchObject({ status: "success", serviceDueDate: null });
    expect(rpc).toHaveBeenCalledWith("set_current_staff_maintenance_due_date", expect.objectContaining({ p_due_date: null }));
  });
  it("returns the exact committed receipt and Swedish calendar day without a whole-page RSC transition", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-28T23:30:00Z"));
    rpc.mockResolvedValue({ data: { serviceDueDate: "2026-11-29", serviceDueVersion: 8 }, error: null });
    const result = await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm());
    expect(result).toMatchObject({ status: "success", serviceDueDate: "2026-11-29", serviceDueVersion: 8, serviceDueToday: "2026-11-29" });
    expect(revalidatePath).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: { serviceDueDate: null, serviceDueVersion: 9 }, error: null });
    expect(await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm({ serviceDueDate: "", expectedVersion: "8" })))
      .toMatchObject({ status: "success", serviceDueDate: null, serviceDueVersion: 9, serviceDueToday: "2026-11-29" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("classifies confirmed dates using the server's Swedish day and the displayed case status", () => {
    const today = maintenanceCalendarDay(new Date("2026-11-28T23:30:00Z"));
    expect(maintenanceDueStateAt(null, today)).toBe("none");
    expect(maintenanceDueStateAt("2026-11-28", today)).toBe("overdue");
    expect(maintenanceDueStateAt("2026-11-29", today)).toBe("today");
    expect(maintenanceDueStateAt("2026-11-30", today)).toBe("upcoming");
    expect(maintenanceDueStateAt("2026-11-28", today, true)).toBe("closed");
    expect(maintenanceDueStateAt(null, today, true)).toBe("none");
  });
  it.each(["", "-1", "1.5", "01", "2147483648"])("rejects a missing or invalid version (%s) before a write", async expectedVersion => {
    expect((await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm({ expectedVersion }))).status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects an impossible calendar date at the action boundary", async () => {
    expect((await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm({ serviceDueDate: "2027-02-30" }))).status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["staff", "permission"])("requires staff and update permission (%s denial)", async boundary => {
    if (boundary === "staff") vi.mocked(requireStaff).mockRejectedValue(new Error("Behörighet saknas."));
    else vi.mocked(requirePermission).mockImplementation(async (_resource, action) => { if (action === "update") throw new Error("Behörighet saknas."); return staff; });
    expect((await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm())).status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("turns PT409 into an explicit reload requirement without revalidating success", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PT409", message: "maintenance_due_date_conflict" } });
    const result = await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm());
    expect(result).toMatchObject({ status: "error", requiresReload: true });
    expect(result.message).toContain("Ditt datum finns kvar");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("does not expose an unexpected database error in the form", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "private SQL details" } });
    const result = await setMaintenanceServiceDueDateAction({ status: "idle" }, dueForm());
    expect(result).toMatchObject({ status: "error" });
    expect(result.message).not.toContain("private SQL");
  });
  it("has distinct absent/upcoming/today/overdue/closed labels", () => {
    expect(maintenanceDueLabel(null, "none")).toBe("Ingen servicefrist satt");
    expect(maintenanceDueLabel("2026-12-01", "upcoming")).toContain("Kommande");
    expect(maintenanceDueLabel("2026-12-01", "today")).toContain("idag");
    expect(maintenanceDueLabel("2026-12-01", "overdue")).toContain("passerad");
    expect(maintenanceDueLabel("2026-12-01", "closed")).toContain("avslutat");
    expect(parseMaintenanceDueFilter(["overdue"])).toBe("all");
  });
});

describe("personal rendered communication receipts", () => {
  it("acknowledges precisely the displayed snapshot without actor inputs or a whole-page refresh", async () => {
    const result = await markVisibleMaintenanceCommunication("request-a", ["shown-1", "shown-2"], "a".repeat(32));
    expect(result).toEqual({ status: "success" });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("acknowledge_current_staff_maintenance", { p_request_id: "request-a", p_comment_ids: ["shown-1", "shown-2"], p_initial_snapshot: "a".repeat(32) });
    expect(requirePermission).toHaveBeenCalledWith("maintenance", "read");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("makes a lost-response replay harmless and does not refresh unchanged state", async () => {
    rpc.mockResolvedValue({ data: 0, error: null });
    expect(await markVisibleMaintenanceCommunication("request-a", ["shown"], null)).toEqual({ status: "success" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it.each([{ commentIds: ["duplicate", "duplicate"] }, { commentIds: ["bad id"] }, { commentIds: Array.from({ length: 51 }, (_, i) => `message-${i}`) }])("rejects malformed, duplicate or oversized snapshots", async ({ commentIds }) => {
    expect((await markVisibleMaintenanceCommunication("request-a", commentIds, null)).status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("denies an expired/nonstaff session without contacting the database", async () => {
    vi.mocked(requireStaff).mockRejectedValue(new Error("Inloggning krävs."));
    expect((await markVisibleMaintenanceCommunication("request-a", ["shown"], null)).status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("preserves unread state on a changed initial snapshot or transport failure", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PT409", message: "maintenance_snapshot_changed" } });
    expect(await markVisibleMaintenanceCommunication("request-a", [], "b".repeat(32))).toMatchObject({ status: "error", requiresReload: true });
    rpc.mockRejectedValueOnce(new Error("Connection interrupted"));
    expect((await markVisibleMaintenanceCommunication("request-a", ["shown"], null)).status).toBe("error");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("never writes a receipt while server rendering, including a prefetched detail", () => {
    const markup = renderToStaticMarkup(React.createElement(MaintenanceReadObserver, { requestId: "request-a", initialSnapshot: "a".repeat(32), commentIds: ["shown"] }));
    expect(markup).toContain("Oläst gäller dig personligen");
    expect(rpc).not.toHaveBeenCalled();
    expect(requirePermission).not.toHaveBeenCalled();
    const due = renderToStaticMarkup(React.createElement(MaintenanceServiceDueForm, { requestId: "request-a", dueDate: "2026-12-01", dueState: "overdue", version: 3, closed: false }));
    expect(due).toContain('name="expectedVersion" value="3"');
    expect(due).toContain("Ta bort datum");
    expect(due).toContain("Servicefrist passerad: 2026-12-01");
  });
});

describe("canonical maintenance queue paging and sender privacy", () => {
  it("passes every existing filter plus unread and due state into the SQL page before hydration", async () => {
    rpc.mockResolvedValue({ data: { items: [], total: 83 }, error: null });
    const filters = { search: "#24", exactStatus: "NEEDS_INFO", priority: "HIGH", category: "VVS", oldest: true,
      propertyId: "property-a", unitId: "unit-a", personId: "person-a", unreadOnly: true, due: "overdue" };
    const result = await listAdminMaintenance("org-a", "all", 100, 50, undefined, filters);
    expect(rpc).toHaveBeenCalledWith("current_staff_maintenance_queue", { p_filters: { ...filters, status: "all" }, p_offset: 100, p_limit: 50 });
    expect(result).toEqual({ requests: [], suppliers: [], total: 83 });
  });
  it("uses the exact detail ID without bypassing the session organization", async () => {
    await listAdminMaintenance("org-a", "all", 0, 1, "request-a");
    expect(rpc).toHaveBeenCalledWith("current_staff_maintenance_queue", { p_filters: { status: "all", requestId: "request-a" }, p_offset: 0, p_limit: 1 });
    rpc.mockClear();
    await expect(listAdminMaintenance("other-org", "all", 0, 50)).rejects.toThrow("Behörighet");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("FV-GR-122 retries the same scoped case after a temporary gateway error", async () => {
    const request = { id: "request-a", guest: { needsLinking: true } };
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Gateway unavailable" }, status: 502 });
    rpc.mockResolvedValueOnce({ data: { items: [request], total: 1 }, error: null, status: 200 });

    await expect(listAdminMaintenance("org-a", "all", 0, 1, "request-a")).resolves.toMatchObject({ requests: [request], total: 1 });
    const params = { p_filters: { status: "all", requestId: "request-a" }, p_offset: 0, p_limit: 1 };
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenNthCalledWith(1, "current_staff_maintenance_queue", params);
    expect(rpc).toHaveBeenNthCalledWith(2, "current_staff_maintenance_queue", params);
  });
  it("FV-GR-122 leaves person-audited and denied requests without automatic retries", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Gateway unavailable" }, status: 502 });
    await expect(listAdminMaintenance("org-a", "all", 0, 1, "request-a", { personId: "person-a" })).rejects.toThrow("Felanmälansadministration");
    expect(rpc).toHaveBeenCalledTimes(1);

    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "Permission denied" }, status: 403 });
    await expect(listAdminMaintenance("org-a", "all", 0, 1, "request-a")).rejects.toThrow("42501");
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("masks protected, missing and foreign sender identities, and never selects the stored historical authorName", async () => {
    const calls = database({
      MaintenanceRequest: [{ id: "request-a", organizationId: "org-a", personId: "resident-a" }],
      MaintenanceComment: [
        { id: "protected", requestId: "request-a", authorUserId: "protected-user", authorPersonId: "resident-a", authorName: "Never disclose protected name", body: "Shown message", isInternal: false },
        { id: "foreign", requestId: "request-a", authorUserId: "foreign-user", authorPersonId: null, authorName: "Foreign historic name", body: "Shown reply", isInternal: false },
        { id: "legacy", requestId: "request-a", authorUserId: null, authorPersonId: null, authorName: "Unverified name", body: "Legacy reply", isInternal: false },
        { id: "internal", requestId: "request-a", authorUserId: "protected-user", body: "Internal must not appear", isInternal: true },
      ],
      User: [{ id: "protected-user", organizationId: "org-a", personId: "resident-a" }, { id: "foreign-user", organizationId: "org-b", personId: "foreign-person" }],
      Person: [{ id: "resident-a", organizationId: "org-a", firstName: "Secret", lastName: "Resident", protectedIdentity: true }],
    });
    const thread = await getMaintenanceWorkspaceHistory("request-a");
    expect(thread?.messages.map(message => [message.id, message.authorName, message.isResidentReply])).toEqual([
      ["protected", "Skyddad användare", true], ["foreign", "Okänd avsändare", false], ["legacy", "Okänd avsändare", false],
    ]);
    expect(JSON.stringify(thread)).not.toMatch(/Never disclose|Foreign historic|Unverified name|Secret|Internal must not appear/);
    expect(calls.find(call => call.table === "MaintenanceComment")?.columns).not.toContain("authorName");
    expect(calls.filter(call => call.table === "User" || call.table === "Person").every(call => call.filters.some(([, key, value]) => key === "organizationId" && value === "org-a"))).toBe(true);
  });
});
