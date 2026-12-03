import { readablePersonExport } from "@/lib/gdpr-readable-export";
import { NextResponse } from "next/server";
import { getCurrentUserSession } from "@/lib/auth";
import { authorizationUnavailable } from "@/lib/auth-status";
import { audit } from "@/lib/audit";
import { getMyGdprExport } from "@/lib/repositories/portal-records";

/**
 * GET /api/auth/gdpr-export
 * Registerutdrag (dataportabilitet enligt GDPR art. 15/20) för inloggad person.
 */
export async function GET(request: Request) {
  const { status, user } = await getCurrentUserSession();
  if (status === "unavailable") {
    return NextResponse.json(
      { error: { code: authorizationUnavailable, message: "Behörigheten kunde inte verifieras. Försök igen om en stund." } },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  if (!user?.personId || !user.organizationId) {
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "Inloggning krävs." } },
      { status: 401 }
    );
  }

  const person = await getMyGdprExport(user.organizationId, user.personId);

  await audit({
    organizationId: user.organizationId,
    userId: user.id,
    action: "gdpr_export",
    entityType: "person",
    entityId: user.personId,
  });

  const html = new URL(request.url).searchParams.get("format") === "html";
  const now = new Date();
  return new NextResponse(html ? readablePersonExport(person,now) : JSON.stringify({ exportedAt: now.toISOString(), data: person }, null, 2), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": html ? "text/html; charset=utf-8" : "application/json",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      "Content-Disposition": `attachment; filename="registerutdrag-${new Date().toISOString().slice(0, 10)}.${html ? "html" : "json"}"`,
    },
  });
}
