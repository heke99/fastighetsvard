import { describe, it, expect } from "vitest";
import {
  canAssignStaffRole,
  getPersonRoleLabels,
  getRoleDisplayNames,
  hasPermission,
  hasOperationalPermission,
  hasApiScope,
  isValidPermission,
  propertyScopeForPermission,
  propertyScopeIncludes,
  SYSTEM_ROLES,
} from "@/lib/permissions";

describe("RBAC-behörigheter", () => {
  it("superadmin (wildcard) har alla behörigheter", () => {
    expect(hasPermission(["*"], "invoices", "delete")).toBe(true);
    expect(hasPermission(["*"], "audit", "read")).toBe(true);
  });

  it("resurs-wildcard ger alla åtgärder på resursen", () => {
    expect(hasPermission(["invoices:*"], "invoices", "update")).toBe(true);
    expect(hasPermission(["invoices:*"], "contracts", "read")).toBe(false);
  });

  it("exakt behörighet krävs annars", () => {
    expect(hasPermission(["units:read"], "units", "read")).toBe(true);
    expect(hasPermission(["units:read"], "units", "update")).toBe(false);
  });

  it("entreprenörsrollen har endast arbetsorderbehörighet", () => {
    const contractor = SYSTEM_ROLES.find((r) => r.slug === "contractor")!;
    expect(hasPermission(contractor.permissions, "workorders", "read")).toBe(true);
    expect(hasPermission(contractor.permissions, "workorders", "update")).toBe(true);
    expect(hasPermission(contractor.permissions, "invoices", "read")).toBe(false);
    expect(hasPermission(contractor.permissions, "persons", "read")).toBe(false);
    expect(hasPermission(contractor.permissions, "contracts", "read")).toBe(false);
  });

  it("ekonomrollen kommer inte åt användaradministration", () => {
    const finance = SYSTEM_ROLES.find((r) => r.slug === "finance")!;
    expect(hasPermission(finance.permissions, "invoices", "update")).toBe(true);
    expect(hasPermission(finance.permissions, "users", "create")).toBe(false);
    expect(hasPermission(finance.permissions, "roles", "create")).toBe(false);
  });

  it("fastighetsägaren kan hantera annonser, ansökningar och erbjudanden", () => {
    const owner = SYSTEM_ROLES.find((role) => role.slug === "property-owner")!;
    expect(hasPermission(owner.permissions, "listings", "create")).toBe(true);
    expect(hasPermission(owner.permissions, "listings", "update")).toBe(true);
    expect(hasPermission(owner.permissions, "applications", "read")).toBe(true);
    expect(hasPermission(owner.permissions, "applications", "update")).toBe(true);
    expect(hasPermission(owner.permissions, "offers", "create")).toBe(true);
    expect(hasPermission(owner.permissions, "roles", "create")).toBe(false);
  });

  it("håller varje åtgärds fastighetsgräns separat från organisationsrättigheter", () => {
    const user = {
      permissions: ["listings:read"],
      propertyPermissions: [
        { propertyId: "property-a", permissions: ["listings:update", "applications:*"] },
        { propertyId: "property-b", permissions: ["listings:delete", "reports:*"] },
      ],
    };
    expect(propertyScopeForPermission(user, "listings", "read")).toBeNull();
    const updateScope = propertyScopeForPermission(user, "listings", "update");
    expect(updateScope).toEqual(["property-a"]);
    expect(propertyScopeIncludes(updateScope, "property-a")).toBe(true);
    expect(propertyScopeIncludes(updateScope, "property-b")).toBe(false);
    expect(propertyScopeForPermission(user, "listings", "delete")).toEqual(["property-b"]);
    expect(propertyScopeForPermission(user, "applications", "update")).toEqual(["property-a"]);
    expect(hasOperationalPermission(user, "reports", "read")).toBe(false);
  });

  it("visar tydliga canonical rollnamn", () => {
    expect(getRoleDisplayNames(["superadmin"])).toEqual(["Ägare / superadmin"]);
    expect(getRoleDisplayNames(["custom"], ["Regional förvaltare"])).toEqual(["Regional förvaltare"]);
    expect(getPersonRoleLabels(["TENANT", "CO_APPLICANT"])).toEqual(["Hyresgäst", "Medsökande"]);
  });

  it("avvisar okända behörighetssträngar", () => {
    expect(isValidPermission("maintenance:update")).toBe(true);
    expect(isValidPermission("maintenance:*")).toBe(true);
    expect(isValidPermission("unknown:read")).toBe(false);
    expect(isValidPermission("maintenance:publish")).toBe(false);
  });

  it("API-scopes fungerar med wildcard per resurs", () => {
    expect(hasApiScope(["invoices:read"], "invoices:read")).toBe(true);
    expect(hasApiScope(["invoices:read"], "invoices:write")).toBe(false);
    expect(hasApiScope(["invoices:*"], "invoices:write")).toBe(true);
    expect(hasApiScope(["*"], "customers:write")).toBe(true);
  });
});


describe("FAD-155 staff delegation", () => {
  const actor = { roleSlugs: ["org-admin"], permissions: ["users:*", "units:read", "invoices:*"] };
  it("denies custom wildcard roles independently of their slug", () => {
    expect(canAssignStaffRole(actor, { slug: "custom-owner", permissions: ["*"] })).toBe(false);
    expect(canAssignStaffRole({ roleSlugs: ["custom:superadmin"], permissions: ["*"] }, { slug: "custom-owner", permissions: ["*"] })).toBe(false);
  });
  it("denies reserved roles and permission escalation", () => {
    expect(canAssignStaffRole(actor, { slug: "org-admin", permissions: ["units:read"] })).toBe(false);
    expect(canAssignStaffRole(actor, { slug: "custom", permissions: ["units:*"] })).toBe(false);
    expect(canAssignStaffRole(actor, { slug: "custom", permissions: ["units:read", "apikeys:read"] })).toBe(false);
    expect(canAssignStaffRole(actor, { slug: "custom", permissions: ["unknown:*"] })).toBe(false);
  });
  it("allows only covered permissions and real owners", () => {
    expect(canAssignStaffRole(actor, { slug: "custom", permissions: ["units:read", "invoices:read"] })).toBe(true);
    expect(canAssignStaffRole({ roleSlugs: ["superadmin"], permissions: ["*"] }, { slug: "custom-owner", permissions: ["*"] })).toBe(true);
    expect(canAssignStaffRole({ roleSlugs: ["superadmin"], permissions: ["*"] }, { slug: "contractor", permissions: [] })).toBe(false);
  });
});
