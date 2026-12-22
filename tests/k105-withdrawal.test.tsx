import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { withdrawApplicationAction } from "@/app/(portal)/mina-sidor/ansokningar/actions";
import { WithdrawApplicationForm } from "@/app/(portal)/mina-sidor/ansokningar/[id]/WithdrawApplicationForm";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ personId: "person", organizationId: "org" }) }));
vi.mock("@/lib/services/applications", () => ({ respondToOffer: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
const operationId = "911ca320-2eb8-44c1-8c56-b09e0fc27411";
const linked = [
  { id: "first", status: "BOOKED" as const, version: 1, startsAt: "2027-01-15T12:00:00" },
  { id: "second", status: "WAITLISTED" as const, version: 3, startsAt: "2027-02-15T14:00:00" },
];

function form() {
  const data = new FormData();
  data.set("applicationId", "application");
  data.set("operationId", operationId);
  for (const { id, status, version } of linked) data.append("viewing", JSON.stringify({ id, status, version }));
  data.set("choice-first", "keep");
  data.set("choice-second", "cancel");
  return data;
}
beforeEach(() => { vi.stubGlobal("React", React); vi.resetAllMocks(); });
afterEach(() => vi.unstubAllGlobals());

it("requires a separate decision for each booking and queue position without preselection", () => {
  const markup = renderToStaticMarkup(<WithdrawApplicationForm applicationId="application" initialOperationId={operationId} viewings={linked} />);
  expect(markup).toContain("Bokad plats");
  expect(markup).toContain("Köplats");
  expect(markup.match(/type="radio"/g)).toHaveLength(4);
  expect(markup).not.toContain("checked");
  expect(markup).toContain('name="choice-first"');
  expect(markup).toContain('name="choice-second"');
});

it("rejects ambiguous or missing choices before submitting", async () => {
  for (const values of [[], ["unknown"], ["keep","cancel"]]) {
    const data = form();
    data.delete("choice-second");
    for (const value of values) data.append("choice-second",value);
    expect((await withdrawApplicationAction({status:"idle"},data)).status).toBe("error");
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("binds choices to their original versions and verifies the returned totals and receipt", async () => {
  const receipt = { applicationId: "application", operationId, status: "WITHDRAWN", kept: 1, cancelled: 1 };
  for (const invalid of [null, { ...receipt, kept: 0 }, { ...receipt, operationId: "other" }]) {
    mocks.rpc.mockResolvedValueOnce({ data: invalid, error: null });
    expect((await withdrawApplicationAction({status:"idle"},form())).status).toBe("error");
  }
  expect(mocks.revalidate).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValueOnce({ data: receipt, error: null });
  expect((await withdrawApplicationAction({status:"idle"},form())).status).toBe("success");
  expect(mocks.rpc).toHaveBeenLastCalledWith("withdraw_rental_application", {
    p_application_id:"application", p_person_id:"person", p_operation_id:operationId, p_reason:null,
    p_viewings:[
      {id:"first", status:"BOOKED", version:1, choice:"keep"},
      {id:"second", status:"WAITLISTED", version:3, choice:"cancel"},
    ],
  });
  expect(mocks.revalidate).toHaveBeenCalledWith("/mina-sidor/visningar");
});
