import { getCurrentUser } from "@/lib/auth";
import { validSigningAssetRoute, signingAssetDisposition } from "@/lib/signing-asset-route";
import { hasPermission } from "@/lib/permissions";
import { readAdminSigningAsset } from "@/lib/repositories/contract-signing-source";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string; version: string; index: string }> },
) {
  const user = await getCurrentUser();
  const { id, version, index } = await params;
  if (!user?.organizationId || !hasPermission(user.permissions, "contracts", "approve") || !validSigningAssetRoute(id, version, index)) {
    return new Response(null, { status: 404, headers: privateHeaders });
  }
  const asset = await readAdminSigningAsset(user.organizationId, id, version, Number(index));
  if (!asset) return new Response(null, { status: 404, headers: privateHeaders });
  return new Response(asset.file, {
    headers: {
      ...privateHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": signingAssetDisposition(asset.name),
    },
  });
}
