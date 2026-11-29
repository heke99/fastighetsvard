"use client";

/** A separate login tab keeps unsaved values and files in this document. */
export function SessionRecoveryNotice({ message }: { message?: string }) {
  if (!message || !/inloggning krävs|logga in (?:igen|för att)|session(?:en)?.*(?:gått ut|utgången)|inte inloggad/i.test(message)) return null;
  return <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>Behåll den här fliken öppen. Logga in i en ny flik och gå sedan tillbaka hit för att försöka igen. Inmatning och valda filer ligger kvar så länge den här sidan är öppen.</p><a href="/logga-in" target="_blank" rel="noopener noreferrer" className="btn-secondary mt-2">Logga in i en ny flik</a></div>;
}
