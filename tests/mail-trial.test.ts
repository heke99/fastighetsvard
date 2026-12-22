import { afterEach, describe, expect, it, vi } from "vitest";
import { filterTrial, trialSelection, type TrialPerson } from "@/lib/mail-trial";
import { buildTrial, trialAccess, verifyTrial } from "@/lib/services/mail-trial";

const person = (id: number): TrialPerson => ({
  id: String(id), name: "Test", email: `test-${id}@example.invalid`, optional: true, portal: false,
  homes: [{ property: "A", building: "1", address: "Hus A", label: "Norra" }], imports: ["job"],
});
const draft = { subject: "Rubrik", body: "Hej", channel: "both" as const };
const actor = { id: "actor", organizationId: "org", roleSlugs: ["superadmin"], permissions: ["*"], supplierId: null };
afterEach(() => vi.unstubAllEnvs());

describe("synthetic communication preview", () => {
  it("only opens the chosen trial for an authorized actor outside production", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("FADDEBO_DIRECT_MAIL_TRIAL", "true");
    vi.stubEnv("FADDEBO_GROUP_MAIL_TRIAL", "false");
    expect(trialAccess(actor, "direct")).toBe(true);
    expect(trialAccess(actor, "group")).toBe(false);
    expect(trialAccess({ ...actor, permissions: ["messages:create"] }, "direct")).toBe(false);
    expect(trialAccess({ ...actor, roleSlugs: ["contractor"] }, "direct")).toBe(false);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(trialAccess(actor, "direct")).toBe(false);
  });
  it("separates properties, buildings and import groups", () => {
    const a = person(1), b = person(2);
    b.homes[0].property = "B";
    b.imports = [];
    expect(filterTrial([a, b], "property:A", "")).toEqual([a]);
    expect(filterTrial([a, b], "building:B:1", "")).toEqual([b]);
    expect(filterTrial([a, b], "import:job", "")).toEqual([a]);
  });
  it("does not merge building identifiers containing a separator", () => {
    const a=person(1), b=person(2);
    a.homes[0].property="A:1";
    a.homes[0].building="2";
    b.homes[0].building="1:2";
    expect(filterTrial([a,b], "building:A%3A1:2", "")).toEqual([a]);
    expect(filterTrial([a,b], "building:A:1%3A2", "")).toEqual([b]);
  });
  it("keeps explicit page selection and drops stale selection on filter changes", () => {
    const ids = ["1", "2", "3"];
    expect(trialSelection(["1"], ids.slice(1), true)).toEqual(ids);
    expect(trialSelection(ids, ["2"], false)).toEqual(["1", "3"]);
    expect(trialSelection(ids, [], false, true)).toEqual([]);
  });
  it("makes a single full email per contact and no extra alert", () => {
    const a = person(1), b = { ...person(2), portal: true };
    const plan = buildTrial([a,b], [a.id,b.id], draft, "scope");
    expect(plan.deliveries).toEqual([
      { personId: "1", to: a.email, channel: "email", subject: draft.subject, body: draft.body },
      { personId: "2", to: b.email, channel: "email", subject: draft.subject, body: draft.body },
      { personId: "2", channel: "portal", subject: draft.subject, body: draft.body },
    ]);
    expect(plan.missingAccount).toBe(1);
    expect(verifyTrial(plan, plan.snapshot)).toEqual({ email: 2, portal: 1 });
  });
  it("blocks shared addresses, opted-out and non-synthetic addresses", () => {
    const a=person(1);
    const rows=[a, { ...person(2), email: a.email }, { ...person(3), optional: false }];
    expect(buildTrial(rows, ["1", "3"], draft, "scope")).toMatchObject({ shared: 1, optedOut: 1, deliveries: [] });
    expect(() => buildTrial([{ ...a, email: "wrong@example.org" }], ["1"], draft, "scope")).toThrow();
  });
  it("prevents expansion, stale approval, changed channels and changed scope", () => {
    const a = person(1);
    const plan = buildTrial([a], ["1"], draft, "scope");
    expect(() => buildTrial([a], ["1", "2"], draft, "scope")).toThrow();
    for (const changed of [
      buildTrial([{ ...a, optional: false }], ["1"], draft, "scope"),
      buildTrial([{ ...a, email: "other@example.invalid" }], ["1"], draft, "scope"),
      buildTrial([a], ["1"], { ...draft, body: "Ny" }, "scope"),
      buildTrial([a], ["1"], { ...draft, channel: "portal" }, "scope"),
      buildTrial([a], ["1"], draft, "other"),
    ]) expect(() => verifyTrial(changed, plan.snapshot)).toThrow();
  });
  it("plans 2000 isolated deliveries without calling a provider", () => {
    const rows=Array.from({ length: 2000 }, (_, i) => person(i));
    const plan=buildTrial(rows, rows.map(row=>row.id), draft, "scope");
    expect(verifyTrial(plan, plan.snapshot)).toEqual({ email: 2000, portal: 0 });
  });
});
