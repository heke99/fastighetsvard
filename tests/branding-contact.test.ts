import { afterEach, expect, it, vi } from "vitest";
import { getBranding } from "@/lib/branding";

afterEach(() => vi.unstubAllEnvs());

it("does not publish missing or placeholder phone numbers", () => {
  vi.stubEnv("BRAND_PHONE", "");
  vi.stubEnv("BRAND_PHONE_HREF", "");
  vi.stubEnv("BRAND_EMERGENCY_PHONE", "013-000 00");
  vi.stubEnv("BRAND_EMERGENCY_PHONE_HREF", "+461300000");
  expect(getBranding().phone).toBeNull();
  expect(getBranding().emergencyPhone).toBeNull();
});

it("publishes a matching phone number and rejects a mismatched link", () => {
  vi.stubEnv("BRAND_PHONE", "070-123 45 67");
  vi.stubEnv("BRAND_PHONE_HREF", "+46701234567");
  vi.stubEnv("BRAND_EMERGENCY_PHONE", "013-123 45 67");
  vi.stubEnv("BRAND_EMERGENCY_PHONE_HREF", "+46131234568");
  expect(getBranding().phone).toEqual({ display: "070-123 45 67", href: "+46701234567" });
  expect(getBranding().emergencyPhone).toBeNull();
});
