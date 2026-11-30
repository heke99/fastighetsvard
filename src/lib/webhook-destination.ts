import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";

const DNS_TIMEOUT_MS = 3000;
const REQUEST_TIMEOUT_MS = 10000;

/** Only public HTTPS DNS destinations on the standard TLS port are supported.
 * Resolve IPv4 and pin the actual TLS connection to an approved address.
 */
export function parseWebhookDestination(value: string): URL | null {
  try {
    // Reject ambiguous raw whitespace, controls and backslashes before URL normalization.
    if (value.length > 2048 || /[\s\u0000-\u001f\u007f\\]/u.test(value)) return null;
    const url = new URL(value);
    const host = url.hostname;
    if (url.protocol !== "https:" || url.username || url.password || url.hash ||
        (url.port && url.port !== "443") || isIP(host) ||
        !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host) ||
        /(?:\.(?:localhost|local|internal|lan|home|invalid|onion)|\.home\.arpa)$/i.test(host)) return null;
    return url;
  } catch { return null; }
}

/** Conservative exclusion of non-public and special-use IPv4 blocks. */
export function isPublicWebhookIpv4(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const [a,b,c] = address.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

type ResolveAddresses = (hostname: string) => Promise<string[]>;
const lookupIpv4: ResolveAddresses = async hostname =>
  (await lookup(hostname, { family: 4, all: true })).map(row => row.address);

export async function resolvePublicWebhookTarget(value: string, resolve: ResolveAddresses = lookupIpv4) {
  const url = parseWebhookDestination(value);
  if (!url) throw new Error("webhook_destination_not_allowed");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const addresses = await Promise.race([
      resolve(url.hostname),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("webhook_dns_timeout")), DNS_TIMEOUT_MS);
      }),
    ]);
    if (!addresses.length || addresses.some(address => !isPublicWebhookIpv4(address))) {
      throw new Error("webhook_destination_not_public");
    }
    return { url, address: addresses[0] };
  } finally { if (timer) clearTimeout(timer); }
}

/** A direct TLS connection uses the vetted IP, original SNI and Host header.
 * No redirect or second DNS lookup can change the approved destination.
 */
export async function sendPublicWebhook(value: string, body: string, headers: Record<string,string>) {
  const { url, address } = await resolvePublicWebhookTarget(value);
  return new Promise<{status:number;ok:boolean}>((resolve, reject) => {
    const req = request({
      hostname: address, port: 443, servername: url.hostname,
      path: url.pathname + url.search, method: "POST", agent: false,
      rejectUnauthorized: true, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { ...headers, Host: url.hostname, "Content-Length": String(Buffer.byteLength(body)) },
    }, res => {
      const status = res.statusCode ?? 0;
      res.destroy();
      resolve({ status, ok: status >= 200 && status < 300 });
    });
    req.on("error", () => reject(new Error("webhook_delivery_network_error")));
    req.end(body);
  });
}
