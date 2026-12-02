import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import AdminPropertiesPage from "@/app/admin/fastigheter/page";

const mocks = vi.hoisted(() => ({
  user: vi.fn(), properties: vi.fn(), notes: vi.fn(), occupancy: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/repositories/admin-records", () => ({ listAdminProperties: mocks.properties }));
vi.mock("@/lib/repositories/notes", () => ({ listNotesPage: mocks.notes }));
vi.mock("@/lib/repositories/rental-occupancy", () => ({ getRentalOccupancy: mocks.occupancy }));
vi.mock("@/app/admin/actions", () => ({ createPropertyAction: vi.fn(), deletePropertyAction: vi.fn() }));
vi.mock("@/app/admin/listing-edit-actions", () => ({ updatePropertyAction: vi.fn() }));
vi.mock("@/components/admin/AdminEditDetails", () => ({
  AdminEditDetails: () => <button>Redigera fastigheten</button>,
  EditTextField: () => null,
}));
vi.mock("@/components/admin/NotesPanel", () => ({ NotesPanel: () => null }));
afterEach(() => vi.unstubAllGlobals());

it("keeps property details and editing available when the supplemental occupancy report fails", async () => {
  vi.stubGlobal("React", React);
  mocks.user.mockResolvedValue({
    organizationId: "org", permissions: ["properties:read", "properties:update", "reports:read"],
  });
  mocks.properties.mockResolvedValue({ items: [{
    id: "property", name: "Syntetisk fastighet", address: "Testgatan 1", city: "Teststad",
    _count: { units: 1, buildings: 0 },
  }], total: 1 });
  mocks.notes.mockResolvedValue({ items: [], total: 0 });
  mocks.occupancy.mockRejectedValue(new Error("private database message"));

  const html = renderToStaticMarkup(await AdminPropertiesPage({ searchParams: Promise.resolve({ fastighet: "property" }) }));
  expect(html).toContain("Fastighetsöversikt");
  expect(html).toContain("Syntetisk fastighet");
  expect(html).toContain("Redigera fastigheten");
  expect(html).toContain("Avtalsbeläggningen är tillfälligt otillgänglig");
  expect(html).not.toContain("private database message");
  expect(mocks.occupancy).toHaveBeenCalledWith("property");
});
