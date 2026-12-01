/** Historical audit entries and new writes use the same normalized secret policy. */
const sensitive = new Set([
  "password", "passwordhash", "tokenhash", "secret", "keyhash",
  "credentialsencrypted", "twofactorsecret", "personalnumber", "credentials",
  "token", "accesstoken", "refreshtoken", "apikey", "authorization",
  "otp", "signingcode", "privatekey", "clientsecret", "recoverycode",
  "sessiontoken", "webhooksecret", "signingotp", "signingcodehash",
]);
export function normalizedAuditKey(key: string) {
  return key.toLowerCase().replace(/[_\-\s]/g, "");
}
export function redactAuditSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditSecrets);
  if (value && typeof value === "object") {
    // Object.fromEntries treats __proto__ as data, not a prototype setter.
    return Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, sensitive.has(normalizedAuditKey(key)) ? "[REDACTED]" : redactAuditSecrets(item)]));
  }
  return value;
}
