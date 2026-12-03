import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { IntakeKind } from "@/lib/public-intake";

const validityMs = 24 * 60 * 60 * 1000;

function signature(kind: IntakeKind, brand: string, operationId: string, expiresAt: number) {
  const secret = process.env.APP_ENCRYPTION_KEY;
  if (!secret || !/^[0-9a-f]{64}$/i.test(secret)) return null;
  return createHmac("sha256", Buffer.from(secret, "hex"))
    .update(JSON.stringify([`guest-${kind}-receipt`, brand, operationId, expiresAt]))
    .digest();
}

export function issueIntakeRecoveryProof(kind: IntakeKind, brand: string, operationId: string) {
  const expiresAt = Date.now() + validityMs;
  const digest = signature(kind, brand, operationId, expiresAt);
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
