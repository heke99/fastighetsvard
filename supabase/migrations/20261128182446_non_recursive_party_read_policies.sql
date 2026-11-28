BEGIN;

-- The parent policies inspect their membership tables. Looking back at the
-- parent from an invoker membership policy recursively expands both policies,
-- even when a different OR branch would authorize the requested row. The
-- helpers inspect exact related rows as their owner and return only a boolean;
-- authorization still comes from the current active application identity.
CREATE FUNCTION public.app_can_read_application_member(p_application_id text, p_person_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public."Application" a
    JOIN public."ApplicationMember" member ON member."applicationId" = a.id
    JOIN public."Person" person ON person.id = member."personId" AND person."organizationId" = a."organizationId"
    WHERE a.id = p_application_id AND member."personId" = p_person_id
      AND a."organizationId" = public.current_app_organization_id()
      AND (member."personId" = public.current_app_person_id()
        OR public.app_has_permission('applications:read'))
  )
$function$;

CREATE FUNCTION public.app_can_read_contract_party(p_contract_id text, p_person_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public."Contract" contract
    JOIN public."ContractParty" party ON party."contractId" = contract.id
    JOIN public."Person" person ON person.id = party."personId" AND person."organizationId" = contract."organizationId"
    WHERE contract.id = p_contract_id AND party."personId" = p_person_id
      AND contract."organizationId" = public.current_app_organization_id()
      AND (party."personId" = public.current_app_person_id()
        OR public.app_has_permission('contracts:read'))
  )
$function$;

REVOKE ALL ON FUNCTION public.app_can_read_application_member(text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.app_can_read_contract_party(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_can_read_application_member(text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_can_read_contract_party(text,text) TO authenticated, service_role;

ALTER POLICY application_member_party_or_staff_read ON public."ApplicationMember"
  USING (public.app_can_read_application_member("applicationId", "personId"));
ALTER POLICY contract_party_rows_read ON public."ContractParty"
  USING (public.app_can_read_contract_party("contractId", "personId"));

COMMIT;
