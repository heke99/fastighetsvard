import { describe, expect, it } from "vitest";
import { auditDateBoundary, auditFieldLabel, readableAuditValue, auditFilterQuery, parseAuditFilters } from "@/lib/admin-audit";
import { apiKeyIpError, API_SCOPE_GROUPS } from "@/lib/api-key-form";
import { API_SCOPES } from "@/lib/permissions";
import { parseApiKeyRestrictions } from "@/lib/api/key-restrictions";
import { appendMessageTemplate, SUPPLEMENT_TEMPLATES } from "@/lib/supplement-templates";
import { hasUnfilledMessageTemplate, sameStaffMessageDraft, STAFF_MESSAGE_TEMPLATES } from "@/lib/staff-messages";
import { integrationFailureHelp } from "@/lib/integration-feedback";
import { inheritedUnitAddress, unitFormSections } from "@/lib/unit-form";
import { elapsedTimeLabel } from "@/lib/elapsed-time";
import { applicationProcessStage } from "@/lib/application-progress";

describe("audit calendar filters", () => {
  it("uses complete Swedish calendar days, including daylight-saving transitions", () => {
    expect(auditDateBoundary("2026-03-29")).toBe("2026-03-28T23:00:00.000Z");
    expect(auditDateBoundary("2026-03-29", true)).toBe("2026-03-29T22:00:00.000Z");
    expect(auditDateBoundary("2026-10-25")).toBe("2026-10-24T22:00:00.000Z");
    expect(auditDateBoundary("2026-10-25", true)).toBe("2026-10-25T23:00:00.000Z");
  });
  it("rejects impossible and reversed dates instead of silently broadening the query", () => {
    for (const value of ["2026-02-30", "2026-13-01", "invalid", "2026-1-01"]) {
      expect(parseAuditFilters({ fran: value }).error).toBeTruthy();
      expect(auditDateBoundary(value)).toBeUndefined();
    }
    expect(parseAuditFilters({ fran: "2026-11-28", till: "2026-11-27" }).error).toBeTruthy();
  });
  it("keeps all supported filters in page links and rejects multi-valued inputs", () => {
    const result = parseAuditFilters({ entity: "contract", action: "update", actor: "user", post: "abc", fran: "2026-11-01", till: "2026-11-28" });
    expect(result.error).toBeUndefined();
    expect(auditFilterQuery(result.filters)).toEqual({ entity: "contract", action: "update", actor: "user", post: "abc", fran: "2026-11-01", till: "2026-11-28" });
    expect(parseAuditFilters({ actor: "attacker", entity: ["contract", "person"] }).filters).toMatchObject({ actor: "", entity: "" });
  });
});

describe("API key field model", () => {
  it("groups every allowed scope once without granting any unchecked scope", () => {
    const flattened = API_SCOPE_GROUPS.flatMap(group => group.scopes);
    expect(flattened).toEqual(API_SCOPES);
    expect(new Set(flattened).size).toBe(API_SCOPES.length);
    expect(API_SCOPE_GROUPS.every(group => group.scopes.every(scope => scope.startsWith(`${group.resource}:`)))).toBe(true);
  });
  it("agrees with authoritative validation for IPv4, IPv6 and unsupported address formats", () => {
    const valid = ["203.0.113.10", " 203.0.113.10 ", "2001:db8::1", "::1", "::ffff:192.0.2.1"];
    for (const value of valid) {
      expect(apiKeyIpError(value)).toBeUndefined();
      expect(parseApiKeyRestrictions("contracts:read", value).allowedIps).toEqual([value.trim()]);
    }
    for (const value of ["203.0.113.999", "203.0.113.1:443", "203.0.113.1/24", "https://example.com", "[::1]", "1.2.3", "1.2.3.04"]) {
      expect(apiKeyIpError(value)).toBeTruthy();
      expect(() => parseApiKeyRestrictions("contracts:read", value)).toThrow();
    }
    expect(apiKeyIpError("")).toBeUndefined();
  });
});

describe("staff template and preview behavior", () => {
  it("appends templates without replacing staff-entered text and refuses overflow", () => {
    expect(appendMessageTemplate("Min egen text", SUPPLEMENT_TEMPLATES[0].body, 4000)).toBe(`Min egen text\n\n${SUPPLEMENT_TEMPLATES[0].body}`);
    expect(appendMessageTemplate("", "En mall", 20)).toBe("En mall");
    expect(appendMessageTemplate("A".repeat(3999), "Mer text", 4000)).toBeNull();
  });
  it("requires template prompts to be filled before delivery", () => {
    for (const template of STAFF_MESSAGE_TEMPLATES) expect(hasUnfilledMessageTemplate(template.body)).toBe(true);
    expect(hasUnfilledMessageTemplate("Underhåll den 2 december kl. 10–12. Ring förvaltningen vid frågor.")).toBe(false);
  });
  it("invalidates a preview whenever audience, priority or message changes", () => {
    const draft = { propertyId: "property-1", subject: "Underhåll", body: "Information", important: false };
    expect(sameStaffMessageDraft(draft, { ...draft })).toBe(true);
    expect(sameStaffMessageDraft(draft, { ...draft, subject: " Underhåll " })).toBe(true);
    for (const change of [{ propertyId: "property-2" }, { important: true }, { subject: "Ny rubrik" }, { body: "Nytt meddelande" }]) {
      expect(sameStaffMessageDraft(draft, { ...draft, ...change })).toBe(false);
    }
  });
});

it("gives actionable sync feedback without calling a partial import fully successful", () => {
  expect(integrationFailureHelp("COMPLETED")).toBeNull();
  expect(integrationFailureHelp("COMPLETED_WITH_ERRORS")).toMatch(/granskningskön/);
  expect(integrationFailureHelp("FAILED", "Okänd provider")).toMatch(/stöds inte/);
  expect(integrationFailureHelp("FAILED", "401 unauthorized")).toMatch(/åtkomst/);
  expect(integrationFailureHelp("FAILED", "timeout")).toMatch(/senaste synkjobb/);
});

it("inherits a unit address while preserving deliberate address edits", () => {
  const previous = { address: "Gatan 1", postalCode: "12345", city: "Staden" };
  const next = { address: "Gatan 2", postalCode: "67890", city: "Annan stad" };
  expect(inheritedUnitAddress(previous, previous, next)).toEqual(next);
  expect(inheritedUnitAddress({ ...previous, address: "Entrén 1B" }, previous, next)).toEqual({ ...next, address: "Entrén 1B" });
  expect(inheritedUnitAddress({ address: "", postalCode: "", city: "" }, undefined, next)).toEqual(next);
});

it("only presents the relevant fields for apartment, sale, commercial and parking units", () => {
  expect(unitFormSections("APARTMENT")).toMatchObject({ residential: true, rooms: true, floor: true, sale: false });
  expect(unitFormSections("APARTMENT_SALE")).toMatchObject({ residential: true, sale: true });
  expect(unitFormSections("OFFICE")).toMatchObject({ residential: false, rooms: false, floor: true });
  expect(unitFormSections("PARKING")).toMatchObject({ residential: false, rooms: false, floor: false, sale: false });
  expect(unitFormSections("PARKING").features).not.toContain("petsAllowed");
});

it("shows elapsed request age consistently for UTC and timezone-less database timestamps", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  expect(elapsedTimeLabel("2026-11-28T11:00:00", now)).toBe("för 1 timme sedan");
  expect(elapsedTimeLabel("2026-11-28T12:00:00+01:00", now)).toBe("för 1 timme sedan");
  expect(elapsedTimeLabel("2026-11-25T12:00:00Z", now)).toBe("för 3 dagar sedan");
  expect(elapsedTimeLabel("2026-11-28T11:59:50Z", now)).toBe("För mindre än en minut sedan");
});

it("shows the current application stage without inventing a passed viewing or history", () => {
  expect(applicationProcessStage("NEEDS_SUPPLEMENT")).toBe(1);
  expect(applicationProcessStage("QUALIFIED")).toBe(1);
  expect(applicationProcessStage("OFFER_SENT")).toBe(3);
  expect(applicationProcessStage("CONTRACT_SIGNED")).toBe(4);
  expect(applicationProcessStage("CLOSED")).toBeNull();
  expect(applicationProcessStage("WITHDRAWN")).toBeNull();
});

it("formats before/after audit fields as readable nested information", () => {
  expect(auditFieldLabel("optionalNotificationsEnabled")).toBe("Valfria informationsmeddelanden");
  expect(readableAuditValue({ recipientCount: 2, isImportant: false, old: null })).toBe("Antal mottagare: 2\nViktigt driftsmeddelande: Nej\nold: –");
  expect(readableAuditValue([{ firstName: "Anna" }, { firstName: "Bo" }])).toBe("Förnamn: Anna\nFörnamn: Bo");
});
