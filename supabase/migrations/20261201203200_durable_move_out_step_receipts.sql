BEGIN;

CREATE FUNCTION public.record_current_move_out_step(
  p_move_out_id text, p_step text, p_evidence_ref text, p_expected_revision uuid, p_operation_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user_id();
  v_organization text := public.current_app_organization_id();
  v_claim record;
  v_receipt jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL OR v_organization IS NULL
    OR NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'invalid_move_out_step' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."MoveOutCase" WHERE id=p_move_out_id AND "organizationId"=v_organization) THEN
    RAISE EXCEPTION 'move_out_not_found' USING ERRCODE='P0002';
  END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(v_organization, 'user', v_actor,
    'move_out_step', p_operation_id::text, encode(extensions.digest(convert_to(
      jsonb_build_array(p_move_out_id,p_step,nullif(btrim(p_evidence_ref),''),p_expected_revision)::text,
      'UTF8'), 'sha256'), 'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;
  v_receipt := public.record_current_move_out_step(p_move_out_id,p_step,p_evidence_ref,p_expected_revision);
  -- The historic operation receipt contains no optional evidence reference.
  v_receipt := v_receipt - 'evidenceRef';
  PERFORM public.complete_idempotent_operation(v_claim."recordId",200,v_receipt);
  RETURN v_receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.record_current_move_out_step(text,text,text,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_current_move_out_step(text,text,text,uuid,uuid) TO authenticated;

COMMIT;
