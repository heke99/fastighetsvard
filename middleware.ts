import type { NextRequest } from "next/server";
import { authRequestPathHeader } from "@/lib/auth-return";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // Only middleware supplies the request target. Never forward a client value.
  request.headers.delete(authRequestPathHeader);
  if (/^\/(?:admin|entreprenor|mina-sidor)(?:\/|$)/.test(request.nextUrl.pathname)) {
    const url = request.nextUrl.clone();
    if (url.searchParams.has("_rsc")) url.searchParams.delete("_rsc");
    request.headers.set(authRequestPathHeader, url.pathname + url.search);
  }
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
