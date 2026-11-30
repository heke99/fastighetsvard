import { authReturnHref, authReturnPath } from "@/lib/auth-return";
export function favoriteLoginHref(listingHref:string) {
 const safe = authReturnPath(listingHref);
 return authReturnHref("/logga-in",safe && /^\/annons\/[^/?#]+(?:[?#].*)?$/.test(safe) ? safe : "/lediga-objekt");
}
