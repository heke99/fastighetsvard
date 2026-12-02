"use server";

import { getCurrentSigningSource } from "@/lib/repositories/contract-signing-source";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getClientIp, getCurrentUser } from "@/lib/auth";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { SigningCodeRateLimitError, SigningCodeRestartRequired } from "@/lib/signing-code-availability";
import {
  requestContractSigningCode,
  requestTermination,
  verifyContractSigningCode,
} from "@/lib/services/contracts";

export interface ContractFormState {
  status: "idle" | "error" | "code_sent" | "success";
  message?: string;
  challengeId?: string;
  maskedDestination?: string;
  expiresAt?: string;
  retryAt?: string;
  requiresReload?: boolean;
  restartCodeRequest?: boolean;
}

export async function signContractAction(
  prev: ContractFormState,
  formData: FormData
): Promise<ContractFormState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) {
    return { ...prev, status: "error", message: "Inloggning krävs." };
  }
  const contractId = String(formData.get("contractId") ?? "");
  const operation = String(formData.get("operation") ?? "");
  if (operation !== "request_code" && operation !== "verify_code") return { ...prev, status: "error", message: "Ogiltig signeringsåtgärd." };

  try {
    const documentHash = String(formData.get("documentHash") ?? "");
    const source = await getCurrentSigningSource(contractId);
    if (!source || source.documentHash !== documentHash || (operation === "request_code" && !source.canSign)) {
      return { status: "error", message: "Avtalsunderlaget har ändrats. Ladda om sidan och läs den aktuella versionen.", requiresReload: true };
    }
    if (operation === "request_code") {
      const operationId = formData.get("deliveryOperationId");
      if (operationId !== null && (typeof operationId !== "string"
        || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(operationId))) {
        return { ...prev, status: "error", message: "Ogiltig kodbegäran. Begär en ny kod.", restartCodeRequest: true };
      }
      const result = await requestContractSigningCode({
        contractId,
        personId: user.personId,
        verifiedEmail: user.email,
        documentHash,
        operationId: operationId ?? undefined,
      });
      return {
        status: "code_sent",
        message: "En sexsiffrig signeringskod har skickats till din verifierade e-postadress.",
        challengeId: result.challengeId,
        maskedDestination: result.maskedDestination,
        expiresAt: utcTimestampForClient(result.expiresAt),
        retryAt: result.retryAt,
      };
    }

    const challengeId = String(formData.get("challengeId") ?? prev.challengeId ?? "");
    const code = String(formData.get("code") ?? "").trim();
    if (!challengeId) return { status: "error", message: "Begär en ny signeringskod." };
    if (formData.get("confirm") !== "1") {
      return { ...prev, status: "error", message: "Du måste bekräfta att du läst avtalsvillkoren." };
    }
    const requestHeaders = await headers();
    await verifyContractSigningCode({
      challengeId,
      contractId,
      documentHash,
      code,
      ip: await getClientIp(),
      userAgent: requestHeaders.get("user-agent") ?? undefined,
    });
  } catch (e) {
    return {
      ...prev,
      status: "error",
      message: e instanceof Error ? e.message : "Signeringen misslyckades.",
      ...(e instanceof SigningCodeRateLimitError ? { retryAt: e.retryAt } : {}),
      restartCodeRequest: e instanceof SigningCodeRestartRequired,
    };
  }

  revalidatePath(`/mina-sidor/avtal/${contractId}`);
  revalidatePath("/mina-sidor/avtal");
  revalidatePath("/mina-sidor");
  return { status: "success", message: "Din verifierade signatur har registrerats." };
}

export async function terminateContractAction(
  _prev: ContractFormState,
  formData: FormData
): Promise<ContractFormState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) {
    return { status: "error", message: "Inloggning krävs." };
  }
  const contractId = String(formData.get("contractId") ?? "");
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
    return { status: "error", message: "Begäran saknar giltig idempotensnyckel. Ladda om sidan." };
  }
  const requestedDate = String(formData.get("moveOutDate") ?? "");
  const moveOutDate = new Date(requestedDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate) || isNaN(moveOutDate.getTime()) || moveOutDate.toISOString().slice(0, 10) !== requestedDate) {
    return { status: "error", message: "Ogiltigt utflyttningsdatum." };
  }
  if (formData.get("confirm") !== "1") {
    return { status: "error", message: "Du måste bekräfta uppsägningen." };
  }
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length > 2000) return { status: "error", message: "Anledningen får innehålla högst 2 000 tecken." };
  try {
    await requestTermination(user.organizationId, contractId, user.personId, moveOutDate, {
      reason: reason || undefined,
      actorUserId: user.id,
      idempotencyKey,
    });
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Uppsägningen misslyckades." };
  }
  revalidatePath(`/mina-sidor/avtal/${contractId}`);
  revalidatePath("/mina-sidor/avtal");
  return {
    status: "success",
    message: "Uppsägningen är registrerad för granskning. Avtalet är fortsatt aktivt under uppsägningstiden.",
  };
}
