import { it, vi, expect, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET as callback } from "@/app/(public)/auth/callback/route";
import { GET } from "@/app/(public)/auth/confirm/route";

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: {
    verifyOtp: async () => ({ data: { session: null, user: null }, error: { code: "otp_expired" } }),
  } }),
}));
afterEach(() => vi.restoreAllMocks());

it.each(["recovery", "signup", "email_change"])("F05 – giltig väg vidare efter utgången länk för %s", async type => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  for (const route of [GET,callback]) {
  const result = await route(new NextRequest("https://example.test/auth/confirm?type=" + type + "&token_hash=local-fixture"));
  const target = new URL(result.headers.get("location")!);
  expect(target.origin).toBe("https://example.test");
  if (type === "recovery") expect(target.pathname).toBe("/glomt-losenord");
  if (type === "signup") expect(target.pathname).toBe("/logga-in");
  if (type === "email_change") expect(target.pathname + target.search).toBe("/logga-in?authfel=adressbyte");
  }
});
