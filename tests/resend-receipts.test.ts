import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/resend/route";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

const key = Buffer.alloc(32, 1);
const providerId = "00000000-0000-4000-8000-000000000001";
const time = new Date().toISOString();
function fixture(type = "email.delivered", age = 0, suffix = "") {
  vi.stubEnv("RESEND_WEBHOOK_SECRET", "whsec_" + key.toString("base64"));
  const body = JSON.stringify({ type, created_at: time, data: { email_id: providerId, subject: "private" } });
  const timestamp = String(Math.floor(Date.now() / 1000) - age);
  const mac = createHmac("sha256", key).update("msg_test." + timestamp + "." + body).digest("base64");
  return new Request("https://example.invalid/api/webhooks/resend", { method: "POST", body: body + suffix,
    headers: { "svix-id": "msg_test", "svix-timestamp": timestamp, "svix-signature": "v1,old v1," + mac } });
}
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
describe("Resend callbacks", () => {
  it("only sends signed, normalized delivery evidence to PostgreSQL", async () => {
    rpc.mockResolvedValue({ data: true });
    expect((await POST(fixture())).status).toBe(204);
    expect(rpc).toHaveBeenCalledWith("record_portal_mail_event", {
      p_provider_id: providerId, p_event: "delivered", p_time: time, p_event_id: "msg_test",
    });
  });
  it("discards stale, altered, unrelated and unconfigured callbacks", async () => {
    expect((await POST(fixture(undefined, 400))).status).toBe(401);
    expect((await POST(fixture(undefined, 0, " "))).status).toBe(401);
    expect((await POST(fixture("email.opened"))).status).toBe(204);
    const request = fixture();
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
    expect((await POST(request)).status).toBe(503);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("requests redelivery while the acknowledgement is still pending", async () => {
    rpc.mockResolvedValue({ data: false });
    expect((await POST(fixture("email.bounced"))).status).toBe(503);
  });
});
