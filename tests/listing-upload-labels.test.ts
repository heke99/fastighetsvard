import { expect, it } from "vitest";
import { listingFileCount, listingFileSize } from "@/lib/listing-upload-labels";

it("shows small files without rounding their size to zero", () => {
  expect(listingFileSize(512)).toBe("512 byte");
  expect(listingFileSize(6345)).toBe("6,2 kB");
  expect(listingFileSize(1572864)).toBe("1,5 MB");
});

it("uses Swedish singular for exactly one file in upload receipts", () => {
  expect([0, 1, 3].map(listingFileCount)).toEqual(["0 filer", "1 fil", "3 filer"]);
});
