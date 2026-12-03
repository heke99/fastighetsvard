import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { readAppEncryptionKey } from "@/lib/crypto";
import type { IntakeKind } from "@/lib/public-intake";

const validityMs = 24 * 60 * 60 * 1000;
let invalidKeyReported = false;

function signature(kind: IntakeKind, brand: string, operationId: string, expiresAt: number) {
  const key = readAppEncryptionKey();
  if (!key) return null;
  return createHmac("sha256", key)
    .update(JSON.stringify([`guest-${kind}-receipt`, brand, operationId, expiresAt]))
    .digest();
}

export function issueIntakeRecoveryProof(kind: IntakeKind, brand: string, operationId: string) {
  const expiresAt = Date.now() + validityMs;
  const digest = signature(kind, brand, operationId, expiresAt);
  if (!digest && process.env.NODE_ENV === "production" && !invalidKeyReported) {
    invalidKeyReported = true;
    console.warn("[public-intake] Signerad kvittens kan inte utfärdas. APP_ENCRYPTION_KEY saknas eller har ogiltigt format.");
  }
  return digest ? `${expiresAt}.${digest.toString("hex")}` : undefined;
}

export function verifyIntakeRecoveryProof(kind: IntakeKind, brand: string, operationId: unknown, proof: unknown): operationId is string {
  if (typeof operationId !== "string" || !/^[\da-f-]{36}$/i.test(operationId) ||
      typeof proof !== "string" || !/^\d{13}\.[\da-f]{64}$/.test(proof)) return false;
  const [expires, supplied] = proof.split(".");
  const expiresAt = Number(expires);
  const now = Date.now();
  if (expiresAt <= now || expiresAt > now + validityMs) return false;
  const digest = signature(kind, brand, operationId, expiresAt);
  return digest !== null && timingSafeEqual(digest, Buffer.from(supplied, "hex"));
}
