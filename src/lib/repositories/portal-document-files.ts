import "server-only";
import { createAdminClientWithTimeout } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type DocumentLocation = {
  storageBucket: string | null;
  storageKey: string;
  mimeType: string;
  organizationId: string;
  personId: string | null;
  applicationId: string | null;
  contractId: string | null;
  maintenanceRequestId: string | null;
};

const inlineMimeTypes = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "video/mp4"]);
const safeSegment = /^[\p{L}\p{N}_ .()-]+$/u;

function isValidLocation(document: DocumentLocation) {
  const { storageBucket, storageKey, organizationId, personId, applicationId, contractId, maintenanceRequestId } = document;
  const segments = storageKey.split("/");
  if (segments.length < 3 || segments[0] !== organizationId ||
      segments.some((segment) => !safeSegment.test(segment) || segment.trim() !== segment || segment === "." || segment === "..")) {
    return false;
  }

  const subject = segments[1];
  switch (storageBucket) {
    case "maintenance-files":
      return segments.length >= 4 && subject === personId && segments[2] === maintenanceRequestId;
    case "application-documents":
      return Boolean(applicationId && (subject === applicationId || subject === personId));
    case "contract-drafts":
    case "signed-contracts":
      return Boolean(contractId && (subject === contractId || subject === personId));
    case "tenant-documents":
    case "inspection-files":
    case "invoice-files":
      return subject === personId || subject === contractId;
    default:
      return false;
  }
}

export async function createMyDocumentFileUrl(documentId: string, download: boolean) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_person_document_catalog", { p_document_id: documentId }).maybeSingle();
  if (error) throw new Error(`Dokumentbehörighet kunde inte kontrolleras (${error.code}).`);
  const document = (data as { payload: DocumentLocation } | null)?.payload;
  if (!document?.storageBucket || !isValidLocation(document)) return null;

  const forceDownload = download || !inlineMimeTypes.has(document.mimeType);
  const result = await createAdminClientWithTimeout(5000).storage.from(document.storageBucket)
    .createSignedUrl(document.storageKey, 60, { download: forceDownload }).catch((error: unknown) => {
      const code = error instanceof Error ? error.name : "unknown";
      console.error("FaddeBo document URL transport failed", { code });
      throw new Error("Dokumentfilen kan inte öppnas just nu.");
    });
  if (result.error) {
    const status = String(result.error.statusCode ?? result.error.status);
    if (status === "404" || status === "NoSuchKey") return null;
    const original = "originalError" in result.error ? result.error.originalError : null;
    const transportCode = original instanceof Error ? original.name : undefined;
    console.error("FaddeBo document URL issuance failed", {
      category: transportCode === "TimeoutError" ? "storage_timeout" : "storage_unavailable",
      status: status === "undefined" ? undefined : status,
    });
    throw new Error("Dokumentfilen kan inte öppnas just nu.");
  }
  return result.data?.signedUrl ?? null;
}
