import { expect, it } from "vitest";
import { parseTenantCsv, prepareTenantImportRows } from "@/lib/services/tenants";
import { parseImportSource, suggestImportMapping, mapImportSource, TENANT_IMPORT_TEMPLATE } from "@/lib/tenant-csv-ui";

const header = "firstName;lastName;unitNumber;contractStartDate;rent;contractNumber;partyRole;deposit;noticePeriodMonths;contractEndDate";
const row = "Synthetic;Main;A;2027-01-02;5000;TEST;TENANT;0;0;2027-01-03";
const co = row.replace("Main","Second").replace("TENANT","CO_TENANT");
function prepare(lines: string[]) {
  const csv = [header,...lines].join("\n");
  const parsed = parseImportSource(csv);
  const mapped = mapImportSource(parsed,suggestImportMapping(parsed.headers));
  return prepareTenantImportRows(parseTenantCsv(mapped.csv).rows);
}
it("K02 K41 keeps explicit zero and end dates and requires an object", () => {
  expect(parseImportSource(TENANT_IMPORT_TEMPLATE).error).toBeUndefined();
  expect(prepare([row])[0]).toMatchObject({deposit:"0",noticePeriodMonths:"0",contractEndDate:"2027-01-03"});
  expect(prepare([row.replace(";A;",";;")])[0].inputError).toContain("objektsnummer");
});
it("K04 groups two parties across a checkpoint and holds all rows on changed terms", () => {
  const prefix=Array.from({length:49},(_,i)=>row.replace(";TEST;", ";C"+i+";").replace(";A;",";U"+i+";"));
  expect(prepare([...prefix,row,co]).slice(49)).toMatchObject([{partyRole:"TENANT",partyCount:2},{partyRole:"CO_TENANT"}]);
  for (const lines of [[row,co.replace("5000","6000")],[row,co.replace("CO_TENANT","TENANT")],[co],[row,co.replace(";A;",";;")]]) {
    expect(prepare(lines).every(r=>r.inputError)).toBe(true);
  }
});
