import Link from "next/link";
import { Logo } from "@/components/Logo";
import { SessionUnavailable } from "@/components/ui/PageFeedback";
import { getContractorWorkspaceUser } from "./access";

export const metadata = { title: "Entreprenörsportal" };
export const dynamic = "force-dynamic";

export default async function ContractorLayout({ children }: { children: React.ReactNode }) {
  if (!await getContractorWorkspaceUser()) return <main className="p-5"><SessionUnavailable /></main>;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex min-h-14 max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-3 sm:w-auto">
            <Logo />
            <span className="badge bg-accent-500 text-stone-900">Entreprenör</span>
          </div>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 text-sm sm:w-auto">
            <Link href="/entreprenor" className="inline-flex min-h-11 min-w-11 max-w-full items-center rounded-md px-2 [overflow-wrap:anywhere] font-medium text-stone-600 hover:text-brand-700">
              Mina arbetsorder
            </Link>
            <Link href="/entreprenor/kalender" className="inline-flex min-h-11 min-w-11 max-w-full items-center rounded-md px-2 [overflow-wrap:anywhere] font-medium text-stone-600 hover:text-brand-700">Kalender</Link>
            <form action="/api/auth/logout" method="POST">
              <button type="submit" className="inline-flex min-h-11 min-w-11 max-w-full items-center rounded-md px-2 [overflow-wrap:anywhere] font-medium text-red-700 hover:underline">Logga ut</button>
            </form>
          </div>
        </div>
      </header>
      <main id="huvudinnehall" className="flex-1 bg-stone-50">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</div>
      </main>
    </div>
  );
}
