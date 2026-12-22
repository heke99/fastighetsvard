import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi, afterEach } from "vitest";
import { AdminContractStatus } from "@/components/admin/AdminContractStatus";

afterEach(() => { vi.unstubAllGlobals(); });
it("K05 K46 shows future, current and ended periods including the earlier end", () => {
  vi.stubGlobal("React",React);
  const contract = {status:"ACTIVE" as const, startDate:"2027-03-20",endDate:"2027-04-15",confirmedTerminationEndsOn:"2027-03-28"};
  const view = (today:string) => renderToStaticMarkup(<AdminContractStatus contract={contract} today={today} />);
  expect(view("2027-03-19")).toContain("Kommande");
  expect(view("2027-03-20")).toContain("Aktivt");
  expect(view("2027-03-28")).toContain("Aktivt");
  expect(view("2027-03-29")).toContain("Perioden har passerat");
});
