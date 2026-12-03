import {expect,it} from "vitest";
import {parseApiDateFilter,assertApiDateRange,parseApiTimestampRange} from "@/lib/api/date-filters";
it.each(["2026-02-30","2026-13-01","2026-02-30T12:00:00Z","2026-01-01T25:00:00Z","not-a-date","2026-01-01T12:00:00"])("FAD-123 rejects %s before repository access",value=>{expect(()=>parseApiDateFilter(value,"from")).toThrow(expect.objectContaining({status:400,code:"invalid_date"}));});
it("FAD-123 preserves ISO offsets and strict invoice calendar dates",()=>{expect(parseApiDateFilter("2028-02-29","due_from","date")).toBe("2028-02-29");expect(parseApiDateFilter("2026-12-01T12:00:00+01:00","updated_since")).toBe("2026-12-01T11:00:00.000Z");expect(parseApiDateFilter("2026-12-01","from")).toBe("2026-12-01T00:00:00.000Z");expect(()=>parseApiDateFilter("2026-12-01T12:00:00Z","due_to","date")).toThrow();expect(()=>assertApiDateRange("2026-12-02","2026-12-01")).toThrow(expect.objectContaining({status:400}));expect(()=>assertApiDateRange(null,"2026-12-01")).not.toThrow();});

it("uses midnight UTC after a calendar end date, including leap days and year boundaries", () => {
  expect(parseApiTimestampRange("2028-02-29", "2028-02-29")).toEqual({
    from: "2028-02-29T00:00:00.000Z", to: { value: "2028-03-01T00:00:00.000Z", operator: "lt" },
  });
  expect(parseApiTimestampRange(null, "9999-12-31").to).toEqual({ value: "10000-01-01T00:00:00.000Z", operator: "lt" });
  expect(() => parseApiTimestampRange("2028-03-01", "2028-02-29")).toThrow(expect.objectContaining({ code: "invalid_date_range" }));
  expect(() => parseApiTimestampRange(null, "0000-12-31")).toThrow(expect.objectContaining({ code: "invalid_date" }));
});

it("keeps explicit timestamps inclusive and compares offsets and fractional precision", () => {
  expect(parseApiTimestampRange("2026-03-19T13:15:00.001001Z", "2026-03-19T14:15:00.001001+01:00")).toEqual({
    from: "2026-03-19T13:15:00.001001Z", to: { value: "2026-03-19T13:15:00.001001Z", operator: "lte" },
  });
  expect(() => parseApiTimestampRange("2026-03-19T13:15:00.001001Z", "2026-03-19T13:15:00.001Z"))
    .toThrow(expect.objectContaining({ code: "invalid_date_range" }));
  expect(parseApiTimestampRange("2026-03-20T00:45:00+01:00", "2026-03-19").from)
    .toBe("2026-03-19T23:45:00.000Z");
});
