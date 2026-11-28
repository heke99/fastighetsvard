type Invitation = {expiresAt?: string | Date | null; acceptedAt?: string | Date | null; revokedAt?: string | Date | null; lockedAt?: string | Date | null};
export function invitationPresentation(invitation: Invitation | null | undefined, now = Date.now()) {
  if (!invitation) return { label: "", active: false, hasHistory: false };
  const expired = !invitation.expiresAt || !(new Date(invitation.expiresAt).getTime() > now);
  if (invitation.acceptedAt) return { label: "Tidigare accepterad länk", active: false, hasHistory: true };
  if (invitation.revokedAt) return { label: "Länken återkallad", active: false, hasHistory: true };
  if (invitation.lockedAt) return { label: "Länken låst", active: false, hasHistory: true };
  if (expired) return { label: "Länken har gått ut", active: false, hasHistory: true };
  return { label: "Aktiv länk skapad – leverans ej verifierad", active: true, hasHistory: true };
}
