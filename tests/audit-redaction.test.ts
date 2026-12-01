import { expect,it } from "vitest";
import { redactAuditSecrets } from "@/lib/audit-redaction";
it("preserves safe audit metadata and redacts normalized nested secrets",()=>{
  expect(redactAuditSecrets({status:"ACTIVE",keyPrefix:"abc",nested:[{PASSWORD:"secret",access_token:"secret",personal_number:"secret",credentialsEncrypted:"secret"}]})).toEqual({status:"ACTIVE",keyPrefix:"abc",nested:[{PASSWORD:"[REDACTED]",access_token:"[REDACTED]",personal_number:"[REDACTED]",credentialsEncrypted:"[REDACTED]"}]});
});
it("handles an own __proto__ JSON key as ordinary data without changing object prototypes",()=>{
  const value=JSON.parse('{"__proto__":{"api_key":"secret"},"constructor":"ordinary"}');
  const result=redactAuditSecrets(value) as Record<string,unknown>;
  expect(Object.hasOwn(result,"__proto__")).toBe(true);
  expect(result["__proto__"]).toEqual({api_key:"[REDACTED]"});
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
});
