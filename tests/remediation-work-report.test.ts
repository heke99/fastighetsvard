import { expect,it } from "vitest";
import { parseWorkReport } from "@/lib/work-report";
it.each(["-1","1x","", "Infinity","1e5"])("rejects invalid required time %s", value => {
 const form=new FormData(); form.set("timeReported",value);
 expect(()=>parseWorkReport(form)).toThrow();
});
it("accepts zero and fractional cost",()=>{const form=new FormData();form.set("timeReported","0");form.set("cost","123,45");expect(parseWorkReport(form)).toMatchObject({timeReported:0,cost:123.45});});
it("matches the database precision for hours and preserves optional report fields", () => {
 const form = new FormData(); form.set("timeReported", "999999,99");
 expect(parseWorkReport(form)).toEqual({ timeReported: 999999.99, cost: undefined, materialsUsed: undefined, notes: undefined });
 form.set("timeReported", "1000000");
 expect(() => parseWorkReport(form)).toThrow("999 999,99");
});
it.each(["materialsUsed", "notes"])("bounds %s on the server and rejects uploaded files in text fields", name => {
 const form = new FormData(); form.set("timeReported", "1.25"); form.set(name, "x".repeat(4000));
 expect(() => parseWorkReport(form)).not.toThrow();
 form.set(name, "x".repeat(4001));
 expect(() => parseWorkReport(form)).toThrow("4 000");
 form.set(name, new File(["report"], "report.txt"));
 expect(() => parseWorkReport(form)).toThrow("textfält");
});
