import { expect, it, vi } from "vitest";
import { formatInvoiceAmount } from "@/lib/invoice-money";
import { maintenanceUnitLabel } from "@/lib/maintenance-location-label";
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
