import { expect,it } from "vitest";
import { parseWorkReport } from "@/lib/work-report";
it.each(["-1","1x","", "Infinity","1e5"])("rejects invalid required time %s", value => {
 const form=new FormData(); form.set("timeReported",value);
 expect(()=>parseWorkReport(form)).toThrow();
});
it("accepts zero and fractional cost",()=>{const form=new FormData();form.set("timeReported","0");form.set("cost","123,45");expect(parseWorkReport(form)).toMatchObject({timeReported:0,cost:123.45});});
