import { expect, it } from "vitest";
import { hasPermission, SYSTEM_ROLES } from "@/lib/permissions";

const editors = new Set(["superadmin", "org-admin", "property-owner", "property-manager", "leasing-agent", "sales-manager"]);
it.each(SYSTEM_ROLES)("checks listing access for $slug before property scoping", ({ slug, permissions }) => {
  expect(hasPermission(permissions, "listings", "read")).toBe(editors.has(slug) || slug === "customer-service");
  for (const action of ["create", "update", "delete"] as const) {
    expect(hasPermission(permissions, "listings", action)).toBe(editors.has(slug));
  }
});
