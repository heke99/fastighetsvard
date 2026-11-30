import { utcTimestampForClient } from "@/lib/utc-timestamp";

export function apiKeyStatus(
  key: { isActive?: boolean; revokedAt?: string | null; expiresAt?: string | null },
  now = Date.now(),
) {
  if (key.revokedAt) return "revoked";
  if (!key.isActive) return "disabled";
  if (key.expiresAt != null) {
    const expiry = utcTimestampForClient(key.expiresAt);
    if (!expiry || !(Date.parse(expiry) > now)) return "expired";
  }
  return "active";
}
