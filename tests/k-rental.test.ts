import { expect, it } from "vitest";
import { offerEventLabel } from "@/lib/offer-availability";
import { transferBounds } from "@/app/admin/omflyttningar/TransferDateFields";
import { ongoingApplicationStatuses, finishedApplicationStatuses } from "@/lib/application-groups";

it("K111 reserves Svarat for decisions made by the recipient", () => {
  for (const status of ["ACCEPTED", "DECLINED"]) expect(offerEventLabel(status)).toBe("Svarat");
  for (const status of ["EXPIRED", "CANCELLED", "WITHDRAWN"]) expect(offerEventLabel(status)).toBe("Avslutat");
  expect(offerEventLabel("SENT")).toBeNull();
});

it("K70 partitions every application status exactly once", () => {
  const all = [...ongoingApplicationStatuses, ...finishedApplicationStatuses];
  expect(all).toHaveLength(16);
  expect(new Set(all).size).toBe(16);
  expect(finishedApplicationStatuses).toEqual(expect.arrayContaining(["NOT_QUALIFIED", "CONTRACT_SIGNED"]));
});

it("K116 computes bounds for the selected lease and new commencement day", () => {
  const option = { id: "first", address: "Test", contractNumber: "A", noticePeriodMonths: 1, earliestEndDate: "2027-01-31" };
  expect(transferBounds(option, "2027-02-01").minimum).toBe("2027-01-31");
  expect(transferBounds(option, "2027-03-01").minimum).toBe("2027-02-28");
  expect(transferBounds({ ...option, earliestEndDate: "2027-04-30", endDate: "2027-04-29" }, "2027-02-01"))
    .toMatchObject({ minimum: "2027-04-30", impossible: true });
});
