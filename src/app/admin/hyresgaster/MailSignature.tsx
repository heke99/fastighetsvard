import { DEFAULT_SIGNATURE, SIGNATURE_LIMIT } from "@/lib/mail-signature";

export function MailSignature() {
  return <label className="block">Signatur
    <textarea name="signature" rows={2} className="input" defaultValue={DEFAULT_SIGNATURE} maxLength={SIGNATURE_LIMIT}/>
    <span className="text-sm text-stone-600">Ändra för det här utskicket eller töm fältet för att skicka utan signatur.</span>
  </label>;
}
