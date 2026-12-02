import { beforeEach, describe, expect, it, vi } from "vitest";
import { listGuestLocationPropertyUnits, searchGuestLocationProperties } from "@/lib/repositories/guest-maintenance-location";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));

function query(data: unknown) {
  const builder = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), ilike: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  };
  return builder;
}

describe("guest maintenance location lookup", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getCurrentUser.mockResolvedValue({ organizationId: "org-a", permissions: ["maintenance:update"] });
  });

  it("limits the address and city query to one stable page within the case brand", async () => {
    const intake = query({ brandId: "brand-a", commonArea: false });
    const properties = query(Array.from({ length: 21 }, (_, i) => ({ id: String(i), address: "Gatan", city: "Ort" })));
    mocks.from.mockReturnValueOnce(intake).mockReturnValueOnce(properties);
    const result = await searchGuestLocationProperties("request-a", "%Gatan", "Ort", 2);
    expect(result.properties).toHaveLength(20);
    expect(result).toMatchObject({ page: 2, hasNext: true });
    expect(intake.eq).toHaveBeenCalledWith("maintenanceRequestId", "request-a");
    expect(properties.eq).toHaveBeenCalledWith("organizationId", "org-a");
    expect(properties.eq).toHaveBeenCalledWith("brandId", "brand-a");
    expect(properties.ilike).toHaveBeenCalledWith("address", "%\\%Gatan%");
    expect(properties.ilike).toHaveBeenCalledWith("city", "%Ort%");
    expect(properties.order).toHaveBeenLastCalledWith("id");
    expect(properties.range).toHaveBeenCalledWith(20, 40);
    expect(mocks.from).not.toHaveBeenCalledWith("Unit");
  });

  it("cannot load units for an unavailable property or read cases without update permission", async () => {
    const intake = query({ brandId: "brand-a", commonArea: false });
    const properties = query(null);
    mocks.from.mockReturnValueOnce(intake).mockReturnValueOnce(properties);
    await expect(listGuestLocationPropertyUnits("request-a", "foreign")).rejects.toThrow("Fastigheten är inte tillgänglig");
    expect(properties.eq).toHaveBeenCalledWith("id", "foreign");
    expect(properties.eq).toHaveBeenCalledWith("brandId", "brand-a");
    expect(mocks.from).not.toHaveBeenCalledWith("Unit");

    mocks.from.mockClear();
    mocks.getCurrentUser.mockResolvedValue({ organizationId: "org-a", permissions: ["maintenance:read"] });
    await expect(searchGuestLocationProperties("request-a", "Gatan", "Ort", 1)).rejects.toThrow("Behörighet saknas");
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
