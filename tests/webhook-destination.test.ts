import { describe, expect, it, vi } from "vitest";
import { parseWebhookDestination, isPublicWebhookIpv4, resolvePublicWebhookTarget } from "@/lib/webhook-destination";
describe("FAD-156 webhook destinations", () => {
  it.each(["http://example.com","https://127.0.0.1","https://[::1]","https://example.com:8443","https://user:pass@example.com","https://service.internal","https://example.com/#fragment"])("rejects unsupported URL %s", value => {
    expect(parseWebhookDestination(value)).toBeNull();
  });
  it.each(["10.0.0.1","127.0.0.1","169.254.169.254","192.168.0.1","172.16.0.1","100.64.1.1","192.0.2.1","224.0.0.1","::1"])("rejects non-public IP %s", address => expect(isPublicWebhookIpv4(address)).toBe(false));
  it("rejects mixed public and private DNS responses", async () => {
    await expect(resolvePublicWebhookTarget("https://example.com", async () => ["8.8.8.8","10.0.0.1"])).rejects.toThrow("webhook_destination_not_public");
  });
  it("returns an explicitly approved address and original TLS host", async () => {
    const resolver = vi.fn(async () => ["8.8.8.8"]);
    const target = await resolvePublicWebhookTarget("https://example.com/hooks?q=1", resolver);
    expect(target.address).toBe("8.8.8.8");
    expect(target.url.hostname).toBe("example.com");
    expect(resolver).toHaveBeenCalledOnce();
  });
});
