export const DEFAULT_SIGNATURE = "Hälsningar,\nTeamet på FaddeBo";
export const SIGNATURE_LIMIT = 500;

export function signedMessage(form: FormData) {
  const body = String(form.get("body") ?? "").trim();
  const signature = String(form.get("signature") ?? "").trim();
  if (!body || body.length > 8000 || signature.length > SIGNATURE_LIMIT) return "";
  if (!signature || body === signature || body.endsWith("\n" + signature)) return body;
  return body + "\n\n" + signature;
}

export function customerMailHref(email: string) {
  const body = "\r\n\r\n" + DEFAULT_SIGNATURE.replaceAll("\n", "\r\n");
  return "mailto:" + encodeURIComponent(email).replace("%40","@") + "?body=" + encodeURIComponent(body);
}
