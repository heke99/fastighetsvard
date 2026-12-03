import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PublicMaintenancePage from "@/app/(public)/felanmalan/page";
import { submitGuestInterest, submitGuestMaintenance } from "@/app/(public)/intake-actions";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => null, getClientIp: async () => null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function form(values: Record<string, string>) {
  const formData = new FormData();
  const contact = {
    operationId: "7f96dc02-97a8-42ad-9bd2-1f65900eb399",
    name: "Exempel Person",
    email: "exempel@example.invalid",
    phone: "0701234567",
    website: "",
  };
  for (const [field, value] of Object.entries({ ...contact, ...values })) formData.set(field, value);
  return formData;
}

describe("public maintenance guidance and field feedback", () => {
  it("shows emergency guidance and the configured phone before the report form", async () => {
    vi.stubEnv("BRAND_EMERGENCY_PHONE", "013-12 34 56");
    vi.stubEnv("BRAND_EMERGENCY_PHONE_HREF", "+4613123456");

    const markup = renderToStaticMarkup(await PublicMaintenancePage());
    const reportForm = markup.indexOf("<form");
    const guidance = markup.indexOf("Vid akuta fastighetsfel, vänta inte på svar från formuläret.");
    expect(guidance).toBeGreaterThan(-1);
    expect(reportForm).toBeGreaterThan(guidance);
    expect(markup.slice(guidance, reportForm)).toContain('href="tel:+4613123456"');
    expect(markup.slice(guidance, reportForm)).toContain('href="tel:112"');
  });

  it("explains how to correct individual report fields before any database call", async () => {
    const result = await submitGuestMaintenance({ status: "idle" }, form({
      city: "Vadstena",
      address: "Testvägen 1",
      apartmentNumber: "1101",
      commonArea: "no",
      masterKey: "",
      phone: "12-34",
      description: "Dropp",
      website: "syntetiskt dold fältinput",
    }));

    expect(result).toEqual({
      status: "error",
      message: "Kontrollera uppgifterna och försök igen.",
      fields: {
        phone: "Ange ett telefonnummer med 5–15 siffror.",
        masterKey: "Välj Ja eller Nej.",
        description: "Beskriv felet med 10–4 000 tecken.",
      },
    });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("uses the field guidance for an interest submission when applicable", async () => {
    const result = await submitGuestInterest({ status: "idle" }, form({
      city: "Felaktig ort",
      rooms: "2",
      listingSlug: "",
      moveIn: "",
      maxRent: "-20",
      householdSize: "",
      wishes: "",
    }));

    expect(result).toMatchObject({
      status: "error",
      fields: {
        city: "Välj en ort eller Valfri ort.",
        maxRent: "Ange ett helt belopp mellan 0 och 1 000 000 kronor.",
      },
    });
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
