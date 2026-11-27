BEGIN;

CREATE INDEX "Document_retention_review_idx"
  ON public."Document" ("organizationId", "retentionUntil", id)
  WHERE "retentionUntil" IS NOT NULL;

CREATE FUNCTION public.list_document_retention_review(
  p_organization_id text,
  p_actor_user_id text,
  p_offset integer,
  p_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
      AND r."isSystem" AND r."organizationId" IS NULL
    WHERE u.id = p_actor_user_id AND u."isActive" AND u."organizationId" = p_organization_id
  ) THEN RAISE EXCEPTION 'permission_denied'; END IF;

  RETURN jsonb_build_object(
    'total', (
      SELECT count(*) FROM public."Document"
      WHERE "organizationId" = p_organization_id AND "retentionUntil" <= timezone('UTC', now())
    ),
    'items', coalesce((
      SELECT jsonb_agg(to_jsonb(d) ORDER BY d."retentionUntil", d.id)
      FROM (
        SELECT id, type, "retentionUntil", ("archivedAt" IS NOT NULL) AS archived
        FROM public."Document"
        WHERE "organizationId" = p_organization_id AND "retentionUntil" <= timezone('UTC', now())
        ORDER BY "retentionUntil", id
        LIMIT least(greatest(coalesce(p_limit, 25), 1), 100)
        OFFSET greatest(coalesce(p_offset, 0), 0)
      ) d
    ), '[]'::jsonb)
  );
END
$function$;

REVOKE ALL ON FUNCTION public.list_document_retention_review(text,text,integer,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_document_retention_review(text,text,integer,integer)
  TO service_role;

COMMIT;
