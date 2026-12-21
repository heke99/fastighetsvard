const appOrigin = "https://app.invalid";
export const authRequestPathHeader = "x-faddebo-auth-request-path";

export function authReturnPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048 || !value.startsWith("/") || value.startsWith("//")) {
    return undefined;
  }
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return undefined;
  const url = new URL(value, appOrigin);
  return url.origin === appOrigin && !url.pathname.startsWith("//") ? value : undefined;
}

export function authReturnHref(path: string, next: unknown): string {
  const safePath = authReturnPath(next);
  if (!safePath) return path;
  const url = new URL(path, appOrigin);
  url.searchParams.set("next", safePath);
  return url.pathname + url.search;
}

export function signupReturnPath(next: unknown, savedNext: unknown): string {
  const requested = authReturnPath(next);
  if (requested && requested !== "/mina-sidor") return requested;
  return authReturnPath(savedNext) ?? "/mina-sidor";
}

export function failedEmailHref(type: string | null, next: unknown, fallback: string) {
  const path = type === "recovery" ? "/glomt-losenord?utgangen=1"
    : type === "email_change" ? "/logga-in?authfel=adressbyte"
    : fallback;
  return authReturnHref(path, next);
}
