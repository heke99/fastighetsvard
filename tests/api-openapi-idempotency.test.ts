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

it("FAD-070: every documented JSON write has a required request body with the canonical fields",async()=>{
 const spec=await (await GET()).json();
 const contracts=[["/customers/{id}","patch",["first_name","last_name","email"]],["/maintenance-requests","post",["category","title","description"]],["/webhook-subscriptions","post",["url","events"]],["/invoices/sync","post",["invoices"]],["/payments/sync","post",["payments"]]] as const;
 for(const [path,method,fields] of contracts){const body=spec.paths[path][method].requestBody;expect(body.required).toBe(true);const schema=body.content["application/json"].schema;for(const field of fields)expect(schema.properties).toHaveProperty(field);}
});
