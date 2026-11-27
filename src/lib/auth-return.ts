const appOrigin = "https://app.invalid";

export function authReturnPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048 || !value.startsWith("/") || value.startsWith("//")) {
    return undefined;
  }
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return undefined;
  return new URL(value, appOrigin).origin === appOrigin ? value : undefined;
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
