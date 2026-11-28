import { expect, it } from "vitest";
import { serializeContract, serializeListing, serializeUnit } from "@/lib/api/serializers";

it.each([0, "0", null])("preserves zero and null from database numeric fields (%s)", (input) => {
  const output = input === null ? null : 0;
  const contract = { deposit: input, rent: 1 } as Parameters<typeof serializeContract>[0];
  const listing = { rent: input, price: input } as Parameters<typeof serializeListing>[0];
  const unit = { rent: input, price: input } as Parameters<typeof serializeUnit>[0];

  expect(JSON.parse(JSON.stringify(serializeContract(contract))).deposit).toBe(output);
  expect(serializeListing(listing)).toMatchObject({ rent: output, price: output });
  expect(serializeUnit(unit)).toMatchObject({ rent: output, price: output });
});
