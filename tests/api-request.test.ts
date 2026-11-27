import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseJsonBody } from "@/lib/api/helpers";

describe("API JSON input", () => {
  const schema = z.object({ amount: z.number() });

  it("maps malformed JSON to a client error", () => {
    expect(() => parseJsonBody('{"amount":', schema)).toThrow(
      expect.objectContaining({ status: 400, code: "invalid_json" }),
    );
  });

  it("keeps schema validation and valid inputs intact", () => {
    expect(() => parseJsonBody('{"amount":"10"}', schema)).toThrow(z.ZodError);
    expect(parseJsonBody('{"amount":10}', schema)).toEqual({ amount: 10 });
  });
});
