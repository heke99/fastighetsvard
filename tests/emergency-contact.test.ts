import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EmergencyContact } from "@/components/EmergencyContact";

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["013000000", "+4613000000"],
  ["0100000", "+46100000"],
])("renders the fallback for an invalid configured number (%s)", (display, href) => {
  vi.stubEnv("BRAND_EMERGENCY_PHONE", display);
  vi.stubEnv("BRAND_EMERGENCY_PHONE_HREF", href);
  const html = renderToStaticMarkup(createElement(EmergencyContact));
  expect(html).toContain("Använd jouruppgifterna för din fastighet");
  expect(html).toContain('href="tel:112"');
  expect(html).not.toContain(`href="tel:${href}"`);
});

it.each([
  ["013-12 34 56", "+4613123456"],
  ["010-123 45 67", "+46101234567"],
])("links to the configured phone when the display and target match (%s)", (display, href) => {
  vi.stubEnv("BRAND_EMERGENCY_PHONE", display);
  vi.stubEnv("BRAND_EMERGENCY_PHONE_HREF", href);
  const html = renderToStaticMarkup(createElement(EmergencyContact));
  expect(html).toContain(`href="tel:${href}"`);
  expect(html).toContain(display);
});
