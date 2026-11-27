BEGIN;

CREATE FUNCTION public.current_person_active_application_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT count(*)::integer
  FROM public."Application" a
  WHERE a."organizationId" = public.current_app_organization_id()
    AND a."status" NOT IN ('CLOSED', 'WITHDRAWN', 'DECLINED')
    AND EXISTS (
      SELECT 1
      FROM public."ApplicationMember" am
      WHERE am."applicationId" = a."id"
        AND am."personId" = public.current_app_person_id()
    )
$function$;

REVOKE ALL ON FUNCTION public.current_person_active_application_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_active_application_count() TO authenticated;

COMMIT;
