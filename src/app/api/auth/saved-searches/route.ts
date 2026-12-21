import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { normalizeSavedSearch, isRetiredSavedSearch, validSearchRange } from "@/lib/saved-search";
import {
  createMySavedSearch,
  deleteMySavedSearch,
  updateMySavedSearch,
} from "@/lib/repositories/portal-records";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  criteria: z.record(z.string(), z.string()).refine(value => !isRetiredSavedSearch(value) && validSearchRange(value)),
});

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return NextResponse.json({ error: { code: "unauthenticated", message: "Logga in igen för att ändra sökningen." } }, { status: 401 });
  const parsed = schema.extend({ id: z.string().min(1).max(128), expectedUpdatedAt: z.string().min(10).max(50).refine(value => Number.isFinite(Date.parse(value))) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "validation_error", message: "Kontrollera sökningens namn och filter." } }, { status: 422 });
  const result = await updateMySavedSearch({
    organizationId: user.organizationId, personId: user.personId, id: parsed.data.id,
    name: parsed.data.name, criteria: normalizeSavedSearch(parsed.data.criteria), expectedUpdatedAt: parsed.data.expectedUpdatedAt,
  });
  if (result.error) return NextResponse.json({ error: { code: "saved_search_update_failed", message: result.error } }, { status: result.status });
  return NextResponse.json({ data: result.data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) {
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "Inloggning krävs." } },
      { status: 401 }
    );
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "validation_error", message: "Ogiltiga fält." } },
      { status: 422 }
    );
  }
  try {
    const { id, created } = await createMySavedSearch({
      organizationId: user.organizationId,
      personId: user.personId,
      name: parsed.data.name,
      criteria: normalizeSavedSearch(parsed.data.criteria),
    });
    return NextResponse.json({ data: { id } }, { status: created ? 201 : 200, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: { code: "saved_search_create_failed", message: "Sökningen kunde inte sparas. Försök igen." } }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.personId) {
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "Inloggning krävs." } },
      { status: 401 }
    );
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id || id.length > 128) {
    return NextResponse.json(
      { error: { code: "validation_error", message: "id krävs." } },
      { status: 422 }
    );
  }
  // Ägarkontroll: endast egna bevakningar kan tas bort.
  try {
    const deleted = await deleteMySavedSearch(user.personId, id);
    return NextResponse.json({ data: { deleted } }, {headers:{"Cache-Control":"private, no-store"}});
  } catch {
    return NextResponse.json({error:{code:"saved_search_delete_failed",message:"Sökningen kunde inte tas bort. Försök igen."}}, {status:503,headers:{"Cache-Control":"private, no-store"}});
  }
}
