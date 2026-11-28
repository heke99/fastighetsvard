export function apiKeyStatus(
  key: { isActive?: boolean; revokedAt?: string | null; expiresAt?: string | null },
  now = Date.now(),
) {
  if (key.revokedAt) return "revoked";
  if (!key.isActive) return "disabled";
  if (key.expiresAt && !(Date.parse(key.expiresAt) > now)) return "expired";
  return "active";
}
