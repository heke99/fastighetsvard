import type { NextRequest } from "next/server";
import { authRequestPathHeader } from "@/lib/auth-return";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  const url = request.nextUrl.clone();
  if (url.searchParams.has("_rsc")) url.searchParams.delete("_rsc");
  // Overwrite any client-provided value with the requested workspace URL.
  request.headers.set(authRequestPathHeader, url.pathname + url.search);
  return updateSession(request);
}

export const config = {
  matcher: ["/admin/:path*", "/mina-sidor/:path*", "/entreprenor/:path*"],
};
