import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EmergencyContact } from "@/components/EmergencyContact";

afterEach(() => vi.unstubAllEnvs());

it("renders the fallback when configured phone values are placeholders", () => {
  vi.stubEnv("BRAND_EMERGENCY_PHONE", "013000000");
  vi.stubEnv("BRAND_EMERGENCY_PHONE_HREF", "+4613000000");
  const html = renderToStaticMarkup(createElement(EmergencyContact));
  expect(html).toContain("Använd jouruppgifterna för din fastighet");
  expect(html).not.toContain("tel:");
});

it("links to the configured phone when the display and target match", () => {
  vi.stubEnv("BRAND_EMERGENCY_PHONE", "013-12 34 56");
  vi.stubEnv("BRAND_EMERGENCY_PHONE_HREF", "+4613123456");
  const html = renderToStaticMarkup(createElement(EmergencyContact));
  expect(html).toContain('href="tel:+4613123456"');
  expect(html).toContain("013-12 34 56");
});
