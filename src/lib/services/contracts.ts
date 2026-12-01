import { randomUUID } from "crypto";
import { hmacSha256, sha256 } from "@/lib/crypto";
import { sendEmail } from "@/lib/email";
import { renderFaddeboEmail } from "@/lib/email-templates";
import { calculateEarliestEndDate } from "@/lib/termination-date";
import { getBranding } from "@/lib/branding";
import {
  activateSignedRentalContract,
  changeRentalContractStatus,
  createRentalContractVersion,
  createEmailSigningChallenge,
  confirmSigningChallengeDelivery,
  requestRentalContractTermination,
  verifyEmailSigningChallenge,
} from "@/lib/repositories/rental-operations";
import type { ContractStatus } from "@/lib/database-types";

export async function changeContractStatus(
  _organizationId: string,
  contractId: string,
  toStatus: ContractStatus,
  opts: {
    expectedStatus: ContractStatus;
    comment?: string;
    idempotencyKey?: string;
  }
) {
  if (toStatus === "ACTIVE") {
    if (!opts.idempotencyKey) throw new Error("Idempotency key krävs för avtalsaktivering.");
    return activateSignedRentalContract({
      contractId,
      idempotencyKey: opts.idempotencyKey,
      requestHash: sha256(JSON.stringify({
        contractId,
        expectedStatus: opts.expectedStatus,
        toStatus,
      })),
    });
  }
  return changeRentalContractStatus({
    contractId,
    expectedStatus: opts.expectedStatus,
    toStatus,
    comment: opts.comment,
  });
}

/** Begär en kortlivad och single-use e-postkod bunden till dokumenthashen. */
function signingOtpHash(challengeSecret: string): string {
  const pepper = process.env.SIGNING_OTP_PEPPER;
  if (!pepper || pepper.length < 32) {
    throw new Error("SIGNING_OTP_PEPPER måste vara minst 32 tecken.");
  }
  return hmacSha256(pepper, challengeSecret);
}

export async function requestContractSigningCode(input: {
  contractId: string;
  personId: string;
  verifiedEmail: string;
  documentHash: string;
  operationId?: string;
}) {
  const operationId = input.operationId ?? randomUUID();
  const destinationHash = sha256(input.verifiedEmail.toLowerCase().trim());
  const seed = signingOtpHash(JSON.stringify(["signing-delivery", operationId, input.contractId,
    input.personId, input.documentHash, destinationHash]));
  const code = (parseInt(seed.slice(0, 12), 16) % 1_000_000).toString().padStart(6, "0");
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const challenge = await createEmailSigningChallenge({
    contractId: input.contractId,
    personId: input.personId,
    codeHash: signingOtpHash(code),
    destinationHash,
    operation: { id: operationId, documentHash: input.documentHash },
    expiresAt,
  });

  if (challenge.documentHash !== input.documentHash) {
    throw new Error("Avtalsunderlaget har ändrats. Ladda om sidan och läs den nya versionen.");
  }
  if (challenge.email.toLowerCase().trim() !== input.verifiedEmail.toLowerCase().trim()) {
    throw new Error("E-postadressen har ändrats. Logga in igen för att signera.");
  }

  if (!challenge.deliveryConfirmed) {
    try {
      await sendEmail({
        to: input.verifiedEmail.toLowerCase().trim(),
        replyTo: getBranding().supportEmail,
        idempotencyKey: `signing-code:${challenge.challengeId}`,
        ...renderFaddeboEmail("signing-code", { code }),
      });
    } catch {
      throw new Error("Leveranstjänsten kunde inte bekräfta koden. Försök igen med samma begäran.");
    }
    await confirmSigningChallengeDelivery(challenge.challengeId);
  }

  return {
    challengeId: challenge.challengeId,
    expiresAt: challenge.expiresAt,
    maskedDestination: input.verifiedEmail.replace(/^(.{1,2}).*(@.*)$/, "$1••••$2"),
    retryAt: challenge.retryAt,
  };
}

/** Verifierar OTP och registrerar signaturen atomiskt mot exakt dokumenthash. */
export async function verifyContractSigningCode(input: {
  challengeId: string;
  contractId: string;
  documentHash: string;
  code: string;
  ip?: string;
  userAgent?: string;
}) {
  if (!/^\d{6}$/.test(input.code)) throw new Error("Signeringskoden ska bestå av sex siffror.");
  return verifyEmailSigningChallenge({
    challengeId: input.challengeId,
    contractId: input.contractId,
    documentHash: input.documentHash,
    codeHash: signingOtpHash(input.code),
    ip: input.ip,
    userAgent: input.userAgent,
  });
}

/** Ny avtalsversion för osignerade avtal. Full adminmigrering till RPC återstår. */
export async function createContractVersion(
  _organizationId: string,
  contractId: string,
  content: Record<string, unknown>,
  expectedContractVersion: number
) {
  return createRentalContractVersion({
    contractId,
    content,
    documentHash: sha256(JSON.stringify(content)),
    expectedContractVersion,
  });
}

export { calculateEarliestEndDate };

/**
 * Registrerar en uppsägningsbegäran men lämnar kontraktet ACTIVE under hela
 * uppsägningstiden. Först complete_move_out får avsluta kontraktet.
 */
export async function requestTermination(
  _organizationId: string,
  contractId: string,
  personId: string,
  desiredMoveOutDate: Date,
  opts: { reason?: string; isInternalTransfer?: boolean; newContractId?: string; actorUserId?: string; idempotencyKey: string }
) {
  const requestHash = sha256(JSON.stringify({
    contractId,
    personId,
    desiredMoveOutDate: desiredMoveOutDate.toISOString(),
    reason: opts.reason ?? null,
    isInternalTransfer: opts.isInternalTransfer ?? false,
    newContractId: opts.newContractId ?? null,
  }));
  return requestRentalContractTermination({
    contractId,
    personId,
    desiredMoveOutDate,
    reason: opts.reason,
    isInternalTransfer: opts.isInternalTransfer,
    newContractId: opts.newContractId,
    idempotencyKey: opts.idempotencyKey,
    requestHash,
  });
}
