import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { hasMySavedSearch } from "@/lib/repositories/portal-records";
import { normalizeSavedSearch } from "@/lib/saved-search";

const input = z.object({ criteria: z.record(z.string(), z.string().max(200)) });
const headers = { "Cache-Control": "private, no-store" };

// Keep search terms out of URLs when a returning tab rechecks its save button.
export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser({ onUnavailable: "throw" });
    if (!user?.organizationId || !user.personId) return NextResponse.json({}, { status: 401, headers });

    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({}, { status: 422, headers });
    const criteria = normalizeSavedSearch(parsed.data.criteria);
    const saved = await hasMySavedSearch(user.organizationId, user.personId, criteria);
    const scope = sha256(JSON.stringify([user.organizationId, user.personId, criteria]));
    return NextResponse.json({ saved, scope }, { headers });
  } catch {
    return NextResponse.json({}, { status: 503, headers });
  }
}
