import { getCurrentUser } from "@/lib/auth";
import { getMySigningEvidence } from "@/lib/repositories/contract-signing-source";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(_: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const user = await getCurrentUser();
  const { id, version } = await params;
  if (!user?.organizationId || !user.personId) return new Response(null, { status: 404, headers: privateHeaders });
  const report = await getMySigningEvidence(user.organizationId, id, version);
  if (!report) return new Response(null, { status: 404, headers: privateHeaders });
  return new Response(JSON.stringify(report, null, 2), { headers: {
    ...privateHeaders,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="signeringsbevis-${version}.json"`,
  } });
}
