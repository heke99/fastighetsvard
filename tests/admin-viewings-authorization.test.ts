import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission, getCurrentUser: mocks.permission }));
vi.mock("@/app/admin/annonser/viewing-actions", () => ({ changeViewingScheduleAction: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
import { listAdminViewingAttendees, listAdminViewings, type AdminViewing } from "@/lib/repositories/admin-viewings";
import AdminViewingsPage from "@/app/admin/visningar/page";

function query(result: unknown) {
  return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn().mockResolvedValue(result), maybeSingle: vi.fn().mockResolvedValue(result), then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve) };
}
const viewing: AdminViewing = { id: "viewing", listingId: "listing", cancelledAt: null, scheduleVersion: 0, kind: "GROUP", startsAt: "2026-12-01T12:00:00", endsAt: "2026-12-01T13:00:00", maxAttendees: 4, location: null, bookedCount: 2, canOpenListing: false, canManageListing: false, listing: { id: "listing", title: "Visning", unit: { id: "unit", propertyId: "property", address: "Gatan 1", city: "Stad", unitNumber: "1" } } };
beforeEach(() => { vi.resetAllMocks(); mocks.permission.mockResolvedValue({ organizationId: "org", permissions: ["viewings:read"] }); });
afterEach(() => vi.unstubAllGlobals());

describe("staff viewing scope and recipient privacy", () => {
  it("requires viewings read permission before touching the elevated client", async () => {
    mocks.permission.mockRejectedValue(new Error("Behörighet saknas"));
    await expect(listAdminViewings({ page: 1, pageSize: 50, period: "upcoming" })).rejects.toThrow("Behörighet");
    expect(mocks.permission).toHaveBeenCalledWith("viewings", "read"); expect(mocks.from).not.toHaveBeenCalled();
  });
  it("scopes every parent and counts occupied places separately from cancelled bookings", async () => {
    const q = query({ data: [{ ...viewing, bookings: [{ count: 2 }] }], error: null, count: 1 }); mocks.from.mockReturnValue(q);
    const result = await listAdminViewings({ page: 2, pageSize: 100, listingId: "listing", period: "upcoming" });
    for (const key of ["organizationId", "listing.organizationId", "listing.unit.organizationId"]) expect(q.eq).toHaveBeenCalledWith(key, "org");
    expect(q.eq).toHaveBeenCalledWith("listingId", "listing"); expect(q.in).toHaveBeenCalledWith("bookings.status", ["BOOKED", "CHECKED_IN", "ATTENDED"]);
    expect(q.range).toHaveBeenCalledWith(100, 199); expect(result.items[0]).toMatchObject({ bookedCount: 2, canOpenListing: false, canManageListing: false });
  });
  it("marks cancelled viewings directly in the all-periods list", async () => {
    vi.stubGlobal("React", React);
    mocks.from.mockReturnValue(query({ data: [
      { ...viewing, cancelledAt: "2026-11-30T09:00:00Z" },
      { ...viewing, id: "planned" },
    ], count: 2, error: null }));
    const page = await AdminViewingsPage({ searchParams: Promise.resolve({ period: "all" }) });
    const html = renderToStaticMarkup(page);
    expect(html.match(/>Inställd</g)).toHaveLength(1);
    expect(html.match(/>Gruppvisning</g)).toHaveLength(2);
  });
  it("does not query attendees for a nominated viewing outside the actor's organization", async () => {
    const parent = query({ data: null, error: null }); mocks.from.mockReturnValue(parent);
    await expect(listAdminViewingAttendees(viewing, { page: 1, pageSize: 50 })).rejects.toThrow("hittades inte");
    expect(parent.eq).toHaveBeenCalledWith("organizationId", "org"); expect(mocks.from).toHaveBeenCalledTimes(1);
  });
  it("withholds identities and contact fields without person-read permission", async () => {
    const parent = query({ data: { id: "viewing", listingId: "listing" }, error: null });
    const attendees = query({ data: [{ id: "attendee", personId: "secret-person", applicationId: "secret-application", status: "BOOKED", createdAt: "2026-11-28" }], error: null, count: 1 });
    mocks.from.mockReturnValueOnce(parent).mockReturnValueOnce(attendees);
    const result = await listAdminViewingAttendees(viewing, { page: 1, pageSize: 50 });
    expect(result.items[0]).toMatchObject({ name: "Deltagare", personId: null, email: null, phone: null, applicationId: null }); expect(mocks.from.mock.calls.map(call => call[0])).toEqual(["Viewing", "ViewingAttendee"]);
  });
  it("masks protected persons even for staff with person-read permission", async () => {
    mocks.permission.mockResolvedValue({ organizationId: "org", permissions: ["viewings:read", "persons:read"] });
    mocks.from.mockReturnValueOnce(query({ data: { id: "viewing", listingId: "listing" }, error: null }))
      .mockReturnValueOnce(query({ data: [{ id: "attendee", personId: "secret-person", applicationId: null, status: "BOOKED", createdAt: "2026-11-28" }], error: null, count: 1 }))
      .mockReturnValueOnce(query({ data: [{ id: "secret-person", firstName: "Hemligt", lastName: "Namn", email: "private@example.invalid", phone: "123", protectedIdentity: true }], error: null }));
    const result = await listAdminViewingAttendees(viewing, { page: 1, pageSize: 50 });
    expect(result.items[0]).toMatchObject({ name: "Skyddad person", personId: null, email: null, phone: null }); expect(JSON.stringify(result)).not.toMatch(/Hemligt|private@example/);
  });
});

it("K66 explains the handoff for sales only, respecting other assigned offer permissions", async () => {
  vi.stubGlobal("React", React);
  const permissions = ["viewings:read", "persons:read"];
  mocks.from.mockReturnValue(query({ data: [], count: 0, error: null }));
  const render = async (grants: string[]) => {
    mocks.permission.mockResolvedValue({ organizationId:"org", permissions:grants, roleSlugs:["sales-manager"] });
    return renderToStaticMarkup(await AdminViewingsPage({searchParams:Promise.resolve({})}));
  };
  expect(await render(permissions)).toContain("Lämna över till en uthyrare");
  expect(await render([...permissions,"applications:read","offers:create"])).not.toContain("Lämna över till en uthyrare");
});
