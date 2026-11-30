BEGIN;

-- Authenticated maintenance staff can resolve an unmatched guest case without
-- trusting any organization, actor, or ownership identifier supplied by the UI.
CREATE FUNCTION public.resolve_guest_maintenance_location(p_request_id text,p_property_id text,p_unit_id text,p_expected_updated_at timestamp,p_verify_key boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_user text := public.current_app_user_id();
  r public."MaintenanceRequest"%ROWTYPE;
  g public."PublicIntake"%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR v_org IS NULL OR v_user IS NULL OR NOT public.app_has_permission('maintenance:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO r FROM public."MaintenanceRequest" WHERE id=p_request_id AND "organizationId"=v_org FOR UPDATE;
  IF NOT FOUND OR r."personId" IS NOT NULL THEN RAISE EXCEPTION 'guest_case_not_found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO g FROM public."PublicIntake" WHERE "maintenanceRequestId"=r.id AND "organizationId"=v_org AND kind='maintenance' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'guest_case_not_found' USING ERRCODE='P0002'; END IF;
  IF r."updatedAt" IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'guest_case_changed' USING ERRCODE='PT409'; END IF;
  IF r.status IN ('CLOSED','REJECTED') OR EXISTS(SELECT 1 FROM public."WorkOrder" w WHERE w."requestId"=r.id AND w."organizationId"=v_org) THEN
    RAISE EXCEPTION 'guest_case_already_assigned' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public."Property" p WHERE p.id=p_property_id AND p."organizationId"=v_org AND p."brandId"=g."brandId" AND p.status IN ('ACTIVE','UNDER_RENOVATION')) THEN
    RAISE EXCEPTION 'invalid_guest_property' USING ERRCODE='22023';
  END IF;
  IF (g."commonArea" AND p_unit_id IS NOT NULL) OR (NOT g."commonArea" AND p_unit_id IS NULL) OR
     (p_unit_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public."Unit" u WHERE u.id=p_unit_id AND u."organizationId"=v_org AND u."propertyId"=p_property_id AND u.status<>'ARCHIVED' AND u.type IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE'))) THEN
    RAISE EXCEPTION 'invalid_guest_unit' USING ERRCODE='22023';
  END IF;
  IF coalesce(p_verify_key,false) AND (g."requestedMasterKey" IS DISTINCT FROM true OR g."commonArea" OR p_unit_id IS NULL) THEN
    RAISE EXCEPTION 'guest_key_permission_invalid' USING ERRCODE='22023';
  END IF;
  UPDATE public."MaintenanceRequest" SET "propertyId"=p_property_id,"unitId"=p_unit_id,"masterKeyAllowed"=coalesce(p_verify_key,false)
    WHERE id=r.id AND "organizationId"=v_org;
  UPDATE public."PublicIntake" SET "needsLinking"=false,"masterKeyVerified"=coalesce(p_verify_key,false),"updatedAt"=now()
    WHERE id=g.id AND "organizationId"=v_org;
  PERFORM public.write_audit_event(v_org,'guest_maintenance_location_resolved','maintenance_request',r.id,
    jsonb_build_object('propertyId',r."propertyId",'unitId',r."unitId",'masterKeyVerified',g."masterKeyVerified"),
    jsonb_build_object('propertyId',p_property_id,'unitId',p_unit_id,'masterKeyVerified',coalesce(p_verify_key,false)),'user',v_user);
  RETURN jsonb_build_object('id',r.id,'masterKeyVerified',coalesce(p_verify_key,false));
END
$function$;
REVOKE ALL ON FUNCTION public.resolve_guest_maintenance_location(text,text,text,timestamp,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_guest_maintenance_location(text,text,text,timestamp,boolean) TO authenticated;

COMMIT;
