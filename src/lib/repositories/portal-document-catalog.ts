import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const documentTypeLabels: Readonly<Record<string, string>> = {
  CONTRACT: "Hyresavtal", TERMINATION: "Uppsägning", INSPECTION_PROTOCOL: "Besiktningsprotokoll",
  KEY_RECEIPT: "Nyckelkvittens", INFO_LETTER: "Informationsbrev", INVOICE: "Faktura",
  CREDIT_NOTE: "Kreditfaktura", PAYMENT_PLAN: "Betalningsplan", POWER_OF_ATTORNEY: "Fullmakt",
  SUBLEASE: "Andrahandsuthyrning", TRANSFER: "Överlåtelse", GUARANTEE: "Borgensförbindelse",
  SALE_DOCUMENT: "Försäljningsdokument", ENERGY_DECLARATION: "Energideklaration", FLOORPLAN: "Ritning", OTHER: "Övrigt",
};

export interface PortalDocument {
  id: string;
  title: string;
  type: string;
  version: number;
  signStatus: string | null;
  createdAt: string;
  hasFile: boolean;
  contract: { id: string; contractNumber: string; address?: string | null; city?: string | null } | null;
}

export async function listMyDocumentPage(page: number, type?: string, search?: string) {
  const client = await createServerSupabaseClient();
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  const { data, error } = await client.rpc("current_person_document_catalog_page", {
    p_offset: (safePage - 1) * 50,
    p_limit: 50,
    p_type: type && Object.hasOwn(documentTypeLabels, type) ? type : null,
    p_search: search?.trim().slice(0, 120) || null,
  });
  if (error) throw new Error(`Dokumenten kunde inte hämtas (${error.code}).`);
  const result = data as { items?: PortalDocument[]; total?: number } | null;
  return { items: result?.items ?? [], total: result?.total ?? 0 };
}
