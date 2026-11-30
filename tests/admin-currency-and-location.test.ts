import { expect, it, vi } from "vitest";
import { formatInvoiceAmount } from "@/lib/invoice-money";
import { maintenanceUnitLabel, maintenancePropertyLabel, maintenanceRequestLocationLabel } from "@/lib/maintenance-location-label";
import { getAdminInvoiceCurrencyMetrics } from "@/lib/repositories/admin-records";

vi.mock("server-only", () => ({}));
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

it("keeps admin report amounts separate by currency and retains EUR cents", async () => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue({
      data: [{ currency: "EUR", paidAmount: "123.49" }, { currency: "SEK", paidAmount: "100.00" }],
      error: null,
    }),
  };
  from.mockReturnValue(query);
  const totals = await getAdminInvoiceCurrencyMetrics("org");
  expect(from).toHaveBeenCalledWith("admin_invoice_currency_metrics");
  expect(query.eq).toHaveBeenCalledWith("organizationId", "org");
  expect(totals.map((total) => formatInvoiceAmount(total.paidAmount, total.currency)))
    .toEqual([expect.stringMatching(/123,49\s+EUR/), expect.stringMatching(/100,00\s+SEK/)]);
});

it("distinguishes two maintenance units at the same address", () => {
  const location = { address: "Testgatan 1", city: "Motala" };
  expect(maintenanceUnitLabel({ ...location, unitNumber: "A-1101" })).toBe("Objekt A-1101 · Testgatan 1 · Motala");
  expect(maintenanceUnitLabel({ ...location, unitNumber: "P-12" })).toBe("Objekt P-12 · Testgatan 1 · Motala");
});

it("FAD-231: distinguishes object type and identically named properties", () => {
  const address={unitNumber:"01",address:"Testgatan 1",city:"Motala"};
  expect(maintenanceUnitLabel({...address,type:"APARTMENT"})).toBe("Bostad · Objekt 01 · Testgatan 1 · Motala");
  expect(maintenanceUnitLabel({...address,type:"PARKING"})).toBe("Parkering · Objekt 01 · Testgatan 1 · Motala");
  expect(maintenancePropertyLabel({name:"Gården",address:"Testgatan 1",city:"Motala"})).not.toBe(maintenancePropertyLabel({name:"Gården",address:"Testgatan 2",city:"Motala"}));
});
it("FAD-174: preserves the historical unit and distinguishes a missing link from a common area", () => {
  expect(maintenanceRequestLocationLabel({unitId:"old",unit:{address:"Testgatan 1",city:"Motala"}})).toBe("Testgatan 1, Motala");
  expect(maintenanceRequestLocationLabel({unitId:"old",unit:null,property:{address:"Testgatan 2"}})).toBe("Tidigare objekt – adress saknas");
  expect(maintenanceRequestLocationLabel({propertyId:"p",property:{address:"Testgatan 2",city:"Motala"}})).toBe("Testgatan 2, Motala · allmänt utrymme");
  expect(maintenanceRequestLocationLabel({})).toBe("Plats saknas");
});
