import { expect, it } from "vitest";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { elapsedTimeLabel } from "@/lib/elapsed-time";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";
import { formatListingDeadline } from "@/lib/listing-deadline";
import { calculateEarliestEndDate } from "@/lib/termination-date";
import { contractDateLabel, contractPeriodNotice } from "@/lib/contract-presentation";
import { isOpenOffer } from "@/lib/offer-availability";
import { formatInvoiceAmount, invoiceBalance, unpaidInvoiceTotals } from "@/lib/invoice-money";

it.each(["2026-02-30T12:00:00Z","2026-11-30T24:00:00Z","2026-11-30T23:60:00Z"])("FAD024/073/093/170 invalid DB time %s never becomes a valid date, offer or elapsed label", value => {
  expect(utcTimestampForClient(value)).toBeUndefined();
  expect(formatViewingDateTime(value)).toBe("Tid saknas");
  expect(formatStockholmDateTimeInput(value)).toBeUndefined();
  expect(elapsedTimeLabel(value)).toBe("Tidpunkt saknas");
  expect(isOpenOffer({status:"SENT",expiresAt:value},0)).toBe(false);
});
it("FAD024/093: supported database offsets agree in display and action",()=>{
  expect(formatViewingDateTime("2026-11-30T14:00:00+01")).toBe(formatViewingDateTime("2026-11-30T13:00:00Z"));
  expect(elapsedTimeLabel("2026-11-30T14:00:00+01",new Date("2026-11-30T13:00:00Z"))).toBe("För mindre än en minut sedan");
  expect(elapsedTimeLabel("2026-11-30T14:00:00+01",new Date("invalid"))).toBe("Tidpunkt saknas");
});
it("FAD038: malformed historical deadlines do not roll into March",()=>{
  expect(formatListingDeadline("2026-02-30T22:59:59Z")).toBe("Datum saknas");
  expect(formatListingDeadline("2026-02-30")).toBe("Datum saknas");
  expect(formatListingDeadline("2028-02-29")).toBe("2028-02-29");
});
it("FAD039: invalid notice periods are rejected; valid zero and year rollover retained",()=>{
  for(const n of [-1,0.5,Infinity,Number.MAX_SAFE_INTEGER]) expect(()=>calculateEarliestEndDate(n,new Date("2026-11-30T23:30:00Z"))).toThrow();
  expect(calculateEarliestEndDate(0,new Date("2026-11-30T23:30:00Z")).toISOString().slice(0,10)).toBe("2026-12-31");
});
it("FAD119: malformed or reversed periods are explicitly unverifiable",()=>{
  expect(contractDateLabel("2026-11-30garbage")).toBe("Datum saknas");
  expect(contractPeriodNotice({status:"ACTIVE",isCurrentTenancy:false,startDate:"2026-12-10",endDate:"2026-12-01"})).toContain("kan inte verifieras");
});
it("FAD048/142: currency display preserves exact decimal text and negative cents",()=>{
  expect(formatInvoiceAmount("90071992547409.91","SEK").replace(/\s/g,"")).toBe("90071992547409,91SEK");
  expect(formatInvoiceAmount("90071992547409.92","SEK")).toBe("–");
  expect(formatInvoiceAmount("-0.01","SEK")).toMatch(/[-−]0,01/);
});
it("FAD089/142: unsafe differences and intermediate totals cannot be acknowledged",()=>{
  expect(Number.isNaN(invoiceBalance("90071992547409.91","-0.01"))).toBe(true);
  expect(invoiceBalance("90071992547409.91","90071992547409.90")).toBe(.01);
  expect(()=>unpaidInvoiceTotals([{currency:"SEK",totalAmount:"90071992547409.91",paidAmount:"-0.01"}])).toThrow("summeras säkert");
});

it("FAD089/142: safe integer cents that cannot survive a numeric currency representation are not returned",()=>{
  expect(Number.isNaN(invoiceBalance("90071992547409.91","0"))).toBe(true);
  expect(()=>unpaidInvoiceTotals([{currency:"SEK",totalAmount:"90071992547409.91",paidAmount:"0"}])).toThrow("summeras säkert");
});
