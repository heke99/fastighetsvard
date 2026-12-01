import Link from "next/link";
import { authReturnHref, authReturnPath } from "@/lib/auth-return";
import { RegisterForm } from "./RegisterForm";

export const metadata = { title: "Skapa konto" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = authReturnPath((await searchParams).next);
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900">Skapa konto</h1>
      <p className="mt-1 text-stone-500">
        Skapa ett konto för dig som söker bostad eller redan hyr hos oss. Du kan söka bostäder,
        spara favoriter och följa dina ansökningar. Personal- och
        fastighetsvärdskonton kan endast skapas av FaddeBos ägarkonto.
      </p>
      <RegisterForm next={next} />
      <p className="mt-6 text-sm text-stone-600">
        Har du redan ett konto?{" "}
        <Link href={authReturnHref("/logga-in", next)} className="inline-flex min-h-11 items-center font-medium text-brand-700 hover:underline">
          Logga in
        </Link>
      </p>
    </div>
  );
}
