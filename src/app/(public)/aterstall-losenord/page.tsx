import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { RecoverySessionGate } from "./RecoverySessionGate";

export const metadata = { title: "Återställ lösenord" };
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: {
  searchParams: Promise<{ code?: string | string[]; error?: string; error_code?: string }>;
}) {
  const params = await searchParams;
  if (typeof params.code === "string" && params.code && !params.error && !params.error_code) {
    redirect("/auth/confirm?" + new URLSearchParams({ type: "recovery", code: params.code }));
  }
  const expectedAuthUserId = (await cookies()).get("faddebo-recovery-account")?.value ?? null;

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900">Välj nytt lösenord</h1>
      <RecoverySessionGate expectedAuthUserId={expectedAuthUserId} invalidLink={Boolean(params.error || params.error_code || params.code)} />
    </div>
  );
}
