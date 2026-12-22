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

/** Eligibility of the verified portal mailbox only. Consent and tenancy are
 * evaluated separately for every individual delivery. */
export function portalAccountStatus(account: {
  email?: string | null; isActive?: boolean; emailVerifiedAt?: string | Date | null;
} | null | undefined, contact: string | null | undefined) {
  const address = contact?.trim().toLowerCase();
  if (!account) return {label:"Inget inloggningskonto", channel:"Portalmejl kräver konto."};
  if (!account.isActive) return {label:"Avstängt konto", channel:"Portalmejl är avstängda."};
  if (!account.emailVerifiedAt) return {label:"Konto skapat · e-post väntar på verifiering", channel:"Portalmejl kräver verifierad adress."};
  const label = "Aktivt konto · e-post verifierad";
  if (!address || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return {label,channel:"Giltig kontaktadress saknas för portalmejl."};
  if (address !== account.email?.trim().toLowerCase()) return {label,channel:"Portalmejl stoppas. Kontakt- och kontoadress skiljer sig."};
  return {label,channel:"Kontaktadressen matchar den verifierade kontoadressen."};
}
