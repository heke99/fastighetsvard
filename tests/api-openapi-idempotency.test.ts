import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/openapi/route";

describe("OpenAPI idempotency contract", () => {
  it.each(["/customers", "/maintenance-requests", "/webhook-subscriptions"])(
    "documents uncertain writes and their error envelope for POST %s",
    async (path) => {
      const spec = await (await GET()).json();
      const operation = spec.paths[path].post;
      expect(operation.parameters).toContainEqual({ $ref: "#/components/parameters/idempotencyKey" });
      for (const [status, code] of [["409", "idempotency_outcome_uncertain"], ["503", "idempotency_completion_uncertain"]]) {
        const response = operation.responses[status];
        expect(response.description).toContain(code);
        expect(response.description).toContain("använd inte en ny nyckel");
        expect(response.content["application/json"].schema.properties.error.properties.code.type).toBe("string");
      }
    },
  );

  it("preserves the distinct retryable batch contract and bounded keys", async () => {
    const spec = await (await GET()).json();
    expect(spec.components.parameters.idempotencyKey.schema.maxLength).toBe(200);
    for (const path of ["/invoices/sync", "/payments/sync"]) {
      expect(spec.paths[path].post.responses["207"]).toBeDefined();
      expect(spec.paths[path].post.responses["503"].description).toContain("återförsöksbar batch");
    }
  });
});
