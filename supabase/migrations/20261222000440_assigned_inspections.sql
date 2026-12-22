BEGIN;

-- Free text inspectorName is historical information, never evidence of assignment.
ALTER TABLE public."Inspection"
  ADD COLUMN "inspectorUserId" text REFERENCES public."User"(id) ON DELETE SET NULL,
  ADD COLUMN "protocolText" text;
CREATE INDEX inspection_assignee ON public."Inspection" ("organizationId","inspectorUserId","scheduledAt",id)
  WHERE "inspectorUserId" IS NOT NULL;

CREATE FUNCTION public.eligible_inspectors(p_org text)
RETURNS TABLE(id text,email text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT u.id,u.email::text FROM public."User" u
  WHERE u."organizationId"=p_org AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
    AND EXISTS (
      SELECT 1 FROM public."UserRole" ur
      JOIN public."Role" r ON r.id=ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId"=p_org)
      JOIN public."RolePermission" rp ON rp."roleId"=r.id
      WHERE ur."userId"=u.id AND ur."propertyId" IS NULL AND r.slug='inspector' AND rp.permission IN ('inspections:*','*')
    );
$$;
REVOKE ALL ON FUNCTION public.eligible_inspectors(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.current_inspection_assignments(p_termination_ids text[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org text := public.current_app_organization_id();
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR org IS NULL OR public.current_app_user_id() IS NULL
     OR NOT public.app_has_permission('contracts:update') OR NOT public.app_has_permission('terminations:read')
     OR NOT public.app_has_permission('inspections:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF cardinality(p_termination_ids) NOT BETWEEN 1 AND 100 OR p_termination_ids IS NULL THEN
    RAISE EXCEPTION 'invalid_terminations' USING ERRCODE='22023';
  END IF;
  RETURN jsonb_build_object(
    'inspectors',COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.email,e.id) FROM public.eligible_inspectors(org) e),'[]'),
    'assignments',COALESCE((SELECT jsonb_agg(jsonb_build_object('terminationId',i."terminationId",'type',i.type,
      'inspectorUserId',i."inspectorUserId",'protocolText',i."protocolText"))
      FROM public."Inspection" i WHERE i."organizationId"=org AND i."terminationId"=ANY(p_termination_ids)
        AND i.type IN ('PRE_MOVE_OUT','FINAL')),'[]')
  );
END;
$$;

CREATE FUNCTION public.assign_move_out_inspection(p_termination_id text,p_type public."InspectionType",p_inspector_id text,p_expected_version integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org text := public.current_app_organization_id();
  actor text := public.current_app_user_id();
  t public."Termination"%ROWTYPE;
  m public."MoveOutCase"%ROWTYPE;
  i public."Inspection"%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR org IS NULL OR actor IS NULL
     OR NOT public.app_has_permission('contracts:update') OR NOT public.app_has_permission('terminations:read')
     OR NOT public.app_has_permission('inspections:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO t FROM public."Termination" WHERE "organizationId"=org AND id=p_termination_id FOR UPDATE;
  IF NOT FOUND OR t.status NOT IN ('CONFIRMED','INSPECTION_BOOKED') OR t.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
  END IF;
  SELECT * INTO m FROM public."MoveOutCase" WHERE "organizationId"=org AND "terminationId"=t.id FOR UPDATE;
  IF NOT FOUND OR m.status NOT IN ('PENDING','IN_PROGRESS') THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('PRE_MOVE_OUT','FINAL') OR
    (p_inspector_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.eligible_inspectors(org) WHERE id=p_inspector_id)) THEN
    RAISE EXCEPTION 'invalid_inspector' USING ERRCODE='22023';
  END IF;
  SELECT * INTO i FROM public."Inspection" WHERE "terminationId"=t.id AND type=p_type FOR UPDATE;
  IF i."completedAt" IS NOT NULL OR (FOUND AND (i."organizationId"<>org OR i."unitId"<>m."unitId"))
    OR i."inspectorUserId" IS NOT DISTINCT FROM p_inspector_id THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
  END IF;
  INSERT INTO public."Inspection" ("organizationId","unitId","terminationId",type,"inspectorUserId")
    VALUES (org,m."unitId",t.id,p_type,p_inspector_id)
    ON CONFLICT ("terminationId",type) WHERE "terminationId" IS NOT NULL DO UPDATE SET "inspectorUserId"=EXCLUDED."inspectorUserId";
  UPDATE public."Termination" SET version=version+1 WHERE id=t.id RETURNING * INTO t;
  PERFORM public.write_audit_event(org,'move_out_inspection_assigned','termination',t.id,
    jsonb_build_object('inspectorUserId',i."inspectorUserId"),
    jsonb_build_object('type',p_type,'inspectorUserId',p_inspector_id,'version',t.version),'user',actor);
  RETURN jsonb_build_object('terminationId',t.id,'type',p_type,'version',t.version);
END;
$$;

CREATE FUNCTION public.current_inspection_work(p_offset integer,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org text := public.current_app_organization_id();
  actor text := public.current_app_user_id();
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR org IS NULL OR actor IS NULL
      OR NOT public.app_has_permission('inspections:read') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid_page' USING ERRCODE='22023';
  END IF;
  RETURN (WITH assigned AS (
    SELECT i.id,i."scheduledAt",i."completedAt",i."terminationId",i.type,i."protocolText",t.version,u.address,u."unitNumber",u.city
    FROM public."Inspection" i
    JOIN public."Termination" t ON t.id=i."terminationId" AND t."organizationId"=org
    JOIN public."MoveOutCase" m ON m."terminationId"=t.id AND m."organizationId"=org AND m."unitId"=i."unitId"
    JOIN public."Unit" u ON u.id=i."unitId" AND u."organizationId"=org
    WHERE i."organizationId"=org AND i."inspectorUserId"=actor AND i.type IN ('PRE_MOVE_OUT','FINAL')
      AND EXISTS (SELECT 1 FROM public.eligible_inspectors(org) WHERE id=actor)
      AND t.status IN ('CONFIRMED','INSPECTION_BOOKED') AND m.status IN ('PENDING','IN_PROGRESS')
  ), page AS (
    SELECT * FROM assigned ORDER BY ("completedAt" IS NOT NULL),"scheduledAt" NULLS FIRST,id LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_build_object('total',(SELECT count(*) FROM assigned),'items',COALESCE((
    SELECT jsonb_agg(jsonb_build_object('terminationId',p."terminationId",'version',p.version,'address',p.address,
      'unitNumber',p."unitNumber",'city',p.city,'protocolText',p."protocolText",'inspection',s.item)
      ORDER BY (p."completedAt" IS NOT NULL),p."scheduledAt" NULLS FIRST,p.id)
    FROM page p CROSS JOIN LATERAL jsonb_array_elements(public.move_out_inspection_summary(org,p."terminationId")) s(item)
    WHERE s.item->>'type'=p.type::text
  ),'[]')));
END;
$$;

CREATE FUNCTION public.record_assigned_inspection(p_termination_id text,p_type public."InspectionType",p_expected_version integer,p_protocol text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org text := public.current_app_organization_id();
  actor text := public.current_app_user_id();
  t public."Termination"%ROWTYPE;
  i public."Inspection"%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR org IS NULL OR actor IS NULL OR NOT public.app_has_permission('inspections:update')
    OR NOT EXISTS (SELECT 1 FROM public.eligible_inspectors(org) WHERE id=actor) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO t FROM public."Termination" WHERE id=p_termination_id AND "organizationId"=org FOR UPDATE;
  SELECT * INTO i FROM public."Inspection" WHERE "terminationId"=t.id AND "organizationId"=org AND type=p_type
    AND type IN ('PRE_MOVE_OUT','FINAL') AND "inspectorUserId"=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  IF p_protocol IS NULL OR length(btrim(p_protocol)) NOT BETWEEN 1 AND 4000 OR p_protocol !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'invalid_protocol' USING ERRCODE='22023';
  END IF;
  IF i."completedAt" IS NOT NULL AND i."protocolText"=btrim(p_protocol) THEN
    RETURN jsonb_build_object('terminationId',t.id,'type',p_type,'version',t.version);
  END IF;
  IF t.version IS DISTINCT FROM p_expected_version OR t.status NOT IN ('CONFIRMED','INSPECTION_BOOKED')
    OR i."completedAt" IS NOT NULL OR i."scheduledAt" IS NULL OR i."scheduledAt">timezone('UTC',clock_timestamp())
    OR NOT EXISTS (SELECT 1 FROM public."MoveOutCase" WHERE "organizationId"=org AND "terminationId"=t.id
      AND "unitId"=i."unitId" AND status IN ('PENDING','IN_PROGRESS') FOR UPDATE)
    OR (p_type='FINAL' AND EXISTS (SELECT 1 FROM public."Inspection" WHERE "terminationId"=t.id AND type='PRE_MOVE_OUT'
      AND "scheduledAt" IS NOT NULL AND "completedAt" IS NULL)) THEN
    RAISE EXCEPTION 'inspection_not_ready' USING ERRCODE='PT409';
  END IF;
  UPDATE public."Inspection" SET "completedAt"=timezone('UTC',clock_timestamp()),"protocolText"=btrim(p_protocol) WHERE id=i.id;
  UPDATE public."Termination" SET version=version+1,
    status=CASE WHEN EXISTS (SELECT 1 FROM public."Inspection" WHERE "terminationId"=t.id AND "scheduledAt" IS NOT NULL
      AND "completedAt" IS NULL) THEN 'INSPECTION_BOOKED'::public."TerminationStatus" ELSE 'CONFIRMED'::public."TerminationStatus" END
    WHERE id=t.id RETURNING * INTO t;
  PERFORM public.write_audit_event(org,'move_out_inspection_recorded','termination',t.id,NULL,
    jsonb_build_object('inspectionId',i.id,'type',p_type,'version',t.version),'user',actor);
  RETURN jsonb_build_object('terminationId',t.id,'type',p_type,'version',t.version);
END;
$$;

CREATE OR REPLACE FUNCTION public.schedule_current_move_out_inspection(
  p_termination_id text, p_type public."InspectionType", p_action text,
  p_scheduled_at timestamptz, p_expected_version integer, p_operation_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user_id();
  v_organization text := public.current_app_organization_id();
  v_termination public."Termination"%ROWTYPE;
  v_case public."MoveOutCase"%ROWTYPE;
  v_inspection public."Inspection"%ROWTYPE;
  v_claim record;
  v_receipt jsonb;
  v_previous timestamp;
  v_scheduled timestamp(3) := p_scheduled_at AT TIME ZONE 'UTC';
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL OR v_organization IS NULL
    OR NOT (public.app_has_permission('contracts:update') OR public.app_has_permission('inspections:update')) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('PRE_MOVE_OUT', 'FINAL') OR p_action IS NULL
    OR p_action NOT IN ('book','reschedule','cancel') OR p_expected_version IS NULL OR p_operation_id IS NULL
    OR (p_action = 'cancel') IS DISTINCT FROM (p_scheduled_at IS NULL) THEN
    RAISE EXCEPTION 'invalid_inspection_schedule' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_termination FROM public."Termination"
    WHERE id = p_termination_id AND "organizationId" = v_organization FOR UPDATE;
  IF NOT public.app_has_permission('contracts:update') AND NOT EXISTS (
    SELECT 1 FROM public."Inspection" i JOIN public.eligible_inspectors(v_organization) e ON e.id=i."inspectorUserId"
    WHERE i."organizationId"=v_organization AND i."terminationId"=v_termination.id AND i.type=p_type AND e.id=v_actor
  ) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  IF v_termination.id IS NULL THEN RAISE EXCEPTION 'termination_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(v_organization, 'user', v_actor,
    'move_out_inspection', p_operation_id::text,
    encode(extensions.digest(convert_to(jsonb_build_array(p_termination_id,p_type,p_action,v_scheduled,p_expected_version)::text,'UTF8'), 'sha256'), 'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  IF v_termination.version IS DISTINCT FROM p_expected_version
    OR v_termination.status NOT IN ('CONFIRMED','INSPECTION_BOOKED') THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;

  IF p_scheduled_at IS NOT NULL AND (NOT isfinite(p_scheduled_at) OR p_scheduled_at <= clock_timestamp()) THEN
    RAISE EXCEPTION 'inspection_time_in_past' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_case FROM public."MoveOutCase"
    WHERE "terminationId" = p_termination_id AND "organizationId" = v_organization FOR UPDATE;
  IF NOT FOUND OR v_case.status NOT IN ('PENDING','IN_PROGRESS') THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  SELECT * INTO v_inspection FROM public."Inspection"
    WHERE "terminationId" = p_termination_id AND "organizationId" = v_organization AND type = p_type FOR UPDATE;
  v_previous := v_inspection."scheduledAt";
  IF v_inspection."completedAt" IS NOT NULL OR (p_action = 'book') IS DISTINCT FROM (v_previous IS NULL) THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  IF p_type='PRE_MOVE_OUT' AND v_scheduled IS NOT NULL AND EXISTS (
    SELECT 1 FROM public."Inspection" WHERE "terminationId"=p_termination_id AND type='FINAL' AND "completedAt" IS NOT NULL
  ) THEN RAISE EXCEPTION 'inspection_order_invalid' USING ERRCODE='22023'; END IF;
  IF v_scheduled IS NOT NULL AND EXISTS (
    SELECT 1 FROM public."Inspection" WHERE "terminationId"=p_termination_id AND "completedAt" IS NULL AND
      ((p_type='PRE_MOVE_OUT' AND type='FINAL' AND "scheduledAt"<=v_scheduled)
       OR (p_type='FINAL' AND type='PRE_MOVE_OUT' AND "scheduledAt">=v_scheduled))
  ) THEN RAISE EXCEPTION 'inspection_order_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public."Inspection" ("organizationId","unitId","terminationId",type,"scheduledAt")
    VALUES (v_organization,v_case."unitId",p_termination_id,p_type,v_scheduled)
    ON CONFLICT ("terminationId",type) WHERE "terminationId" IS NOT NULL DO UPDATE SET "scheduledAt" = EXCLUDED."scheduledAt"
    RETURNING * INTO v_inspection;
  UPDATE public."Termination" t SET version = t.version + 1,
    status = CASE WHEN EXISTS (SELECT 1 FROM public."Inspection" i WHERE i."terminationId" = t.id
      AND i."organizationId" = v_organization AND i."scheduledAt" IS NOT NULL AND i."completedAt" IS NULL)
      THEN 'INSPECTION_BOOKED'::public."TerminationStatus" ELSE 'CONFIRMED'::public."TerminationStatus" END
    WHERE t.id = p_termination_id RETURNING * INTO v_termination;
  PERFORM public.write_audit_event(v_organization, 'move_out_inspection_scheduled', 'termination', p_termination_id,
    jsonb_build_object('scheduledAt',v_previous),
    jsonb_build_object('inspectionId',v_inspection.id,'type',p_type,'action',p_action,'scheduledAt',v_scheduled,
      'version',v_termination.version,'changedAt',clock_timestamp()),
    'user', v_actor);
  v_receipt := jsonb_build_object('terminationId',p_termination_id,'type',p_type,'scheduledAt',v_scheduled,'version',v_termination.version);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",200,v_receipt);
  RETURN v_receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.current_inspection_assignments(text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_inspection_assignments(text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.assign_move_out_inspection(text,public."InspectionType",text,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assign_move_out_inspection(text,public."InspectionType",text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.current_inspection_work(integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_inspection_work(integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.record_assigned_inspection(text,public."InspectionType",integer,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_assigned_inspection(text,public."InspectionType",integer,text) TO authenticated;
COMMIT;
