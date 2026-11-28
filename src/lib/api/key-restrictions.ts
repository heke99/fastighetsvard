import { isIP } from "node:net";
import { API_SCOPES } from "@/lib/permissions";

function parseList(value: string) {
  return [...new Set(value.split(",").map((part) => part.trim()).filter(Boolean))];
}

export function parseApiKeyRestrictions(scopeList: string, ipList = "") {
  const scopes = parseList(scopeList);
  const allowedIps = parseList(ipList);
  if (!scopes.length || scopes.some((scope) => !(API_SCOPES as readonly string[]).includes(scope))) {
    throw new Error("Ange endast behörigheter från listan.");
  }
  if (allowedIps.some((ip) => !isIP(ip))) {
    throw new Error("IP-begränsningen innehåller en ogiltig IPv4- eller IPv6-adress.");
  }
  return { scopes, allowedIps };
}
