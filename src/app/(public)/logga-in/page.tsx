import Link from "next/link";
import { authReturnHref, authReturnPath } from "@/lib/auth-return";
import { LoginForm } from "./LoginForm";
import { ResendConfirmationForm } from "./ResendConfirmationForm";

export const metadata = { title: "Logga in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    verifiering?: string;
    authfel?: string;
    aterstallt?: string;
    aktiverat?: string;
  }>;
}) {
  const { next: requestedNext, verifiering, authfel, aterstallt, aktiverat } = await searchParams;
  const next = authReturnPath(requestedNext);
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900">Logga in</h1>
      <p className="mt-1 text-stone-500">
        {next?.startsWith("/admin") ? "Logga in för att förvalta fastigheter. För fastighetsägare och behörig personal." : next?.startsWith("/entreprenor") ? "Logga in för att se och hantera dina arbetsorder." : "Logga in på Mina sidor för att hantera ditt boende eller följa dina bostadsansökningar. Personal och entreprenörer kommer till sina respektive arbetsytor."}
      </p>
      {verifiering === "skickad" && (
        <div className="mt-5 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
          <p role="status" className="font-medium">
            Kontrollera din e-post och öppna bekräftelselänken innan du loggar in.
          </p>
        </div>
      )}
      {authfel && (
        <div role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {authfel === "adressbyte"
            ? "Länken för e-postbyte har gått ut eller är ogiltig. Logga in med din nuvarande adress och begär ett nytt byte i din profil."
            : "Länken kunde inte verifieras eller har gått ut. Begär en ny länk och försök igen."}
        </div>
      )}
      {aktiverat === "1" && (
        <p role="status" className="mt-5 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
          Ditt konto är aktiverat. Logga in med lösenordet du valde.
        </p>
      )}
      {aterstallt === "1" && (
        <div role="status" className="mt-5 rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800">
          Ditt lösenord är uppdaterat. Logga in med det nya lösenordet.
        </div>
      )}
      <LoginForm next={next} />
      <ResendConfirmationForm next={next} initiallyOpen={Boolean((authfel && authfel !== "adressbyte") || verifiering === "skickad")} />
      <div className="mt-6 space-y-2 text-sm">
        <p>
          <Link href={authReturnHref("/glomt-losenord", next)} className="inline-flex min-h-11 items-center font-medium text-brand-700 hover:underline">
            Glömt lösenord?
          </Link>
        </p>
        <p className="text-stone-600">
          Inget konto?{" "}
          <Link href={authReturnHref("/skapa-konto", next)} className="inline-flex min-h-11 items-center font-medium text-brand-700 hover:underline">
            Skapa konto
          </Link>
        </p>
      </div>
    </div>
  );
}
