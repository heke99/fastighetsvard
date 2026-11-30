import { NextRequest, NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { sha256 } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, type ApiContext, authenticateApiRequest, checkRateLimit, touchApiKeyUsage } from "./auth";
import type { ApiScope } from "@/lib/permissions";

export interface Pagination {
  page: number;
  perPage: number;
  skip: number;
  take: number;
}

export function parsePagination(req: NextRequest): Pagination {
  const url = new URL(req.url);
  const rawPage = url.searchParams.get("page") ?? "1";
  const rawSize = url.searchParams.get("per_page") ?? "25";
  if (!/^\d+$/.test(rawPage) || !/^\d+$/.test(rawSize)) throw new ApiError(400, "invalid_pagination", "Ange heltal för page och per_page.");
  const page = Number(rawPage);
  const size = Number(rawSize);
  const perPage = Math.min(100, size);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(size) || size < 1 ||
      page * perPage > 2_147_483_647) throw new ApiError(400, "invalid_pagination", "Sidnumret eller sidstorleken är utanför tillåtet intervall.");
  return { page, perPage, skip: (page - 1) * perPage, take: perPage };
}

export function paginatedResponse<T>(
  items: T[],
  total: number,
  pagination: Pagination,
  ctx: ApiContext
) {
  return apiJson(
    {
      data: items,
      meta: {
        page: pagination.page,
        per_page: pagination.perPage,
        total,
        total_pages: Math.ceil(total / pagination.perPage),
      },
    },
    200,
    ctx
  );
}

export function apiJson(body: unknown, status: number, ctx?: ApiContext) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (ctx) {
    headers["X-Request-Id"] = ctx.requestId;
    headers["X-Correlation-Id"] = ctx.correlationId;
  }
  return NextResponse.json(body, { status, headers });
}

export function apiError(error: unknown, ctx?: ApiContext) {
  if (error instanceof ApiError) {
    return apiJson(
      { error: { code: error.code, message: error.message, details: error.details ?? null } },
      error.status,
      ctx
    );
  }
  if (error instanceof ZodError) {
    return apiJson(
      {
        error: {
          code: "validation_error",
          message: "Ogiltiga fält i anropet.",
          details: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      422,
      ctx
    );
  }
  console.error("[api] Oväntat fel:", error);
  return apiJson(
    { error: { code: "internal_error", message: "Ett internt fel inträffade." } },
    500,
    ctx
  );
}

/**
 * Wrapper för API v1-routes: autentisering, scope-kontroll, rate limiting
 * och enhetlig felhantering.
 */
export function withApiAuth(
  scope: ApiScope | undefined,
  handler: (req: NextRequest, ctx: ApiContext, params: Record<string, string>) => Promise<NextResponse>
) {
  return async (
    req: NextRequest,
    routeCtx: { params: Promise<Record<string, string>> }
  ): Promise<NextResponse> => {
    let ctx: ApiContext | undefined;
    try {
      ctx = await authenticateApiRequest(req, scope);
      await checkRateLimit(ctx.apiKey.id);
      await touchApiKeyUsage(ctx.apiKey);
      const params = await routeCtx.params;
      return await handler(req, ctx, params ?? {});
    } catch (error) {
      return apiError(error, ctx);
    }
  };
}

export async function parseBody<T, Input>(req: NextRequest, schema: ZodType<T, Input>): Promise<T> {
  return parseJsonBody(await req.text(), schema);
}

export function parseJsonBody<T, Input>(bodyText: string, schema: ZodType<T, Input>): T {
  let json: unknown;
  try {
    json = JSON.parse(bodyText);
  } catch {
    throw new ApiError(400, "invalid_json", "Request body måste vara giltig JSON.");
  }
  return schema.parse(json);
}

interface AtomicIdempotencyClaim {
  recordId: string;
  isReplay: boolean;
  responseStatus: number | null;
  responseBody: unknown;
}

/**
 * Atomisk API-idempotens. Claim, request-hash-konflikt och replay avgörs av
 * PostgreSQL innan domänoperationen körs. Check-then-create används inte.
 */
export async function withIdempotency(
  req: NextRequest,
  ctx: ApiContext,
  bodyText: string,
  execute: () => Promise<{ status: number; body: unknown; retryable?: boolean }>
): Promise<NextResponse> {
  const key = req.headers.get("idempotency-key");
  if (!key) {
    const result = await execute();
    return apiJson(result.body, result.status, ctx);
  }
  if (key.length > 200) {
    throw new ApiError(400, "invalid_idempotency_key", "Idempotency-Key är för lång.");
  }

  const client = createAdminClient();
  const operation = `api:${req.method}:${new URL(req.url).pathname}`;
  const { data, error } = await client.rpc("claim_idempotent_operation", {
    p_organization_id: ctx.organizationId,
    p_actor_type: "api_key",
    p_actor_id: ctx.apiKey.id,
    p_operation: operation,
    p_idempotency_key: key,
    p_request_hash: sha256(bodyText),
    p_lease_seconds: 120,
  });
  if (error) {
    if (error.message.includes("idempotency_key_reused_with_different_request")) {
      throw new ApiError(409, "idempotency_conflict", "Samma Idempotency-Key har använts med en annan request-body.");
    }
    if (error.message.includes("operation_already_processing")) {
      throw new ApiError(409, "idempotency_in_progress", "En identisk begäran behandlas redan.");
    }
    if (error.message.includes("operation_outcome_uncertain")) {
      throw new ApiError(409, "idempotency_outcome_uncertain", "Den tidigare begäran kan ha slutförts. Använd inte en ny nyckel; kontrollera resultatet med support.");
    }
    throw new ApiError(503, "idempotency_unavailable", "Idempotens kunde inte verifieras.");
  }

  const raw = Array.isArray(data) ? data[0] : data;
  const claim = raw as AtomicIdempotencyClaim | null;
  if (!claim?.recordId) {
    throw new ApiError(503, "idempotency_unavailable", "Idempotenssvaret var ogiltigt.");
  }
  if (claim.isReplay) {
    return apiJson(claim.responseBody, claim.responseStatus ?? 200, ctx);
  }

  const uncertain = async (result?: { status: number; body: unknown }) => {
    try {
      const saved = await client.rpc("mark_idempotent_operation_uncertain", {
        p_record_id: claim.recordId,
        p_response_status: result?.status ?? null,
        p_response_body: result?.body ?? null,
        p_error: "uncertain_api_outcome",
      });
      if (saved.error) console.error("[api] Unable to save uncertain receipt", { recordId: claim.recordId });
    } catch {
      console.error("[api] Unable to save uncertain receipt", { recordId: claim.recordId });
    }
    return new ApiError(503, "idempotency_completion_uncertain", "Operationen kan ha slutförts. Använd inte en ny nyckel; kontrollera resultatet med support.");
  };

  let result: Awaited<ReturnType<typeof execute>>;
  try {
    result = await execute();
  } catch (error) {
    // These validation failures occur before domain writes. Other failures may
    // occur after a successful write and cannot safely be replayed.
    if (error instanceof ZodError || (error instanceof ApiError && error.code === "invalid_json")) {
      let failure;
      try {
        failure = await client.rpc("fail_idempotent_operation", {
          p_record_id: claim.recordId, p_error: "invalid_request",
        });
      } catch {
        throw await uncertain();
      }
      if (failure.error) throw await uncertain();
      throw error;
    }
    throw await uncertain();
  }

  if (result.retryable) {
    // Explicitly retryable batch operations use durable external row identities.
    let failure;
    try {
      failure = await client.rpc("fail_idempotent_operation", {
        p_record_id: claim.recordId, p_error: "batch_incomplete",
      });
    } catch {
      throw await uncertain(result);
    }
    if (failure.error) throw await uncertain(result);
    return apiJson(result.body, result.status, ctx);
  }
  try {
    const completion = await client.rpc("complete_idempotent_operation", {
      p_record_id: claim.recordId,
      p_response_status: result.status,
      p_response_body: result.body,
    });
    if (completion.error) throw new Error("receipt_not_saved");
  } catch {
    throw await uncertain(result);
  }
  return apiJson(result.body, result.status, ctx);
}
