import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { processInboundAccountingWebhooks } from "@/lib/services/inbound-accounting";
import {
  createInboundWebhookEvent,
  findInboundWebhookConnection,
} from "@/lib/repositories/inbound-webhook-records";

/**
 * POST /api/webhooks/accounting/{provider}
 *
 * Inkommande webhooks från bokföringssystem.
 * - Signaturverifiering (HMAC, header `X-Webhook-Signature`, format t=<unix>,v1=<hmac>).
 * - Replay-skydd via tidsstämpel i signaturen (5 min tolerans).
 * - Idempotens via unikt (organisation, provider, event-id): samma event
 *   som skickas flera gånger skapar aldrig dubbla kunder/fakturor/betalningar.
 */

interface WebhookEnvelope {
  id: string;
  type: string;
  organization_id?: string;
  data: Record<string, unknown>;
}

export async function POST(
  req: NextRequest,
  routeCtx: { params: Promise<{ provider: string }> }
) {
  const { provider } = await routeCtx.params;
  const bodyText = await req.text();
  if (Buffer.byteLength(bodyText,"utf8") > 1024*1024) return NextResponse.json({error:{code:"payload_too_large",message:"För stort meddelande."}},{status:413});
  const signature = req.headers.get("x-webhook-signature") ?? "";

  let envelope: WebhookEnvelope;
  try {
    envelope = JSON.parse(bodyText);
  } catch {
    return NextResponse.json(
      { error: { code: "invalid_json", message: "Body måste vara giltig JSON." } },
      { status: 400 }
    );
  }
  if (!envelope || typeof envelope.id !== "string" || !envelope.id || typeof envelope.type !== "string" || !envelope.type || envelope.id.length>200 || envelope.type.length>100 || (envelope.organization_id!==undefined && (typeof envelope.organization_id!=="string" || !envelope.organization_id || envelope.organization_id.length>128))) {
    return NextResponse.json(
      { error: { code: "invalid_event", message: "Event måste ha id och type." } },
      { status: 400 }
    );
  }

  // Hitta anslutningen (per provider). Hemligheten ligger på anslutningen.
  const connection = await findInboundWebhookConnection(
    provider,
    envelope.organization_id
  );
  if (!connection?.webhookSecret) {
    return NextResponse.json(
      { error: { code: "unknown_provider", message: "Ingen aktiv integration för denna provider." } },
      { status: 404 }
    );
  }

  const signatureValid = verifyWebhookSignature(connection.webhookSecret, bodyText, signature);
  if (!signatureValid) {
    await audit({
      organizationId: connection.organizationId,
      actorType: "webhook",
      action: "webhook_signature_invalid",
      entityType: "inbound_webhook",
      after: { provider, eventId: envelope.id },
    });
    return NextResponse.json(
      { error: { code: "invalid_signature", message: "Ogiltig signatur." } },
      { status: 401 }
    );
  }

  const event = await createInboundWebhookEvent({
    organizationId: connection.organizationId,
    provider,
    eventId: envelope.id,
    eventType: envelope.type,
    payload: envelope,
  });
  if(event.conflict){
    await audit({organizationId:connection.organizationId,actorType:"webhook",action:"webhook_event_payload_conflict",entityType:"inbound_webhook",entityId:event.id,after:{provider,eventId:envelope.id}});
    return NextResponse.json({error:{code:"event_id_conflict",message:"Händelsens ID har redan använts med annat innehåll."}},{status:409});
  }
  if (event.processingState === null || event.processingState === "PROCESSED" || event.processingState === "DEAD_LETTER") {
    return NextResponse.json({ received: true, duplicate: event.duplicate }, { status: 200 });
  }

  let result: Awaited<ReturnType<typeof processInboundAccountingWebhooks>>;
  try {
    result = await processInboundAccountingWebhooks(event.id);
  } catch {
    // The verified event has already been saved. Do not lose the retry signal.
    return NextResponse.json({ received: true, processed: false, duplicate: event.duplicate }, { status: 503 });
  }
  return NextResponse.json(
    { received: true, processed: result.processed > 0, duplicate: event.duplicate },
    { status: result.failed > 0 ? 503 : result.processed + result.discarded > 0 ? 200 : 202 },
  );
}
