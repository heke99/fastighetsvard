import { z } from "zod";
import {
  withApiAuth,
  parsePagination,
  paginatedResponse,
  parseJsonBody,
  withIdempotency,
} from "@/lib/api/helpers";
import { serializeWebhookSubscription } from "@/lib/api/serializers";
import { OUTBOUND_EVENTS } from "@/lib/services/webhooks";
import { generateToken } from "@/lib/crypto";
import { parseWebhookDestination } from "@/lib/webhook-destination";
import { audit } from "@/lib/audit";
import {
  createApiWebhookSubscription,
  listApiWebhookSubscriptions,
} from "@/lib/repositories/external-api-records";

export const GET = withApiAuth("webhook-subscriptions:read", async (req, ctx) => {
  const pagination = parsePagination(req);
  const { items, total } = await listApiWebhookSubscriptions({
    organizationId: ctx.organizationId,
    skip: pagination.skip,
    take: pagination.take,
  });
  return paginatedResponse(items.map(serializeWebhookSubscription), total, pagination, ctx);
});

const createSchema = z.object({
  url: z.string().max(2048).refine((u) => parseWebhookDestination(u) !== null, {
    message: "Webhook-URL måste vara en publik HTTPS-domän på port 443, utan användaruppgifter eller fragment.",
  }),
  events: z
    .array(z.enum(OUTBOUND_EVENTS as unknown as [string, ...string[]]))
    .min(1),
});

export const POST = withApiAuth("webhook-subscriptions:write", async (req, ctx) => {
  const bodyText = await req.text();
  return withIdempotency(req, ctx, bodyText, async () => {
    const input = parseJsonBody(bodyText, createSchema);
    const secret = `whsec_${generateToken(32)}`;
    const subscription = await createApiWebhookSubscription({
      organizationId: ctx.organizationId,
      url: input.url,
      secret,
      events: input.events,
    });
    await audit({
      organizationId: ctx.organizationId,
      actorType: "api_key",
      actorId: ctx.apiKey.id,
      action: "create",
      entityType: "webhook_subscription",
      entityId: subscription.id,
      correlationId: ctx.correlationId,
    });
    // Hemligheten visas endast en gång vid skapandet.
    return {
      status: 201,
      body: { data: { ...serializeWebhookSubscription(subscription), secret } },
    };
  });
});
