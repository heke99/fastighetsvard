BEGIN;

-- Stage B: preserve legacy RPC signature during rolling release; new edit forms require expectedUpdatedAt.
CREATE OR REPLACE FUNCTION public.edit_listing_record(
  p_organization_id text, p_user_id text, p_record_type text, p_record_id text, p_values jsonb
) RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
DECLARE
  v_before jsonb;
  v_updated_at timestamp without time zone;
  v_unit_id text;
BEGIN
  CASE p_record_type
    WHEN 'property' THEN
      SELECT jsonb_build_object('name', "name", 'address', "address", 'city', "city",
          'publiclyListed', "publiclyListed", 'photoUrl', "photoUrl", 'designation', "designation", 'yearBuilt', "yearBuilt")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Property"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='40001';
      END IF;
      UPDATE public."Property" SET
        "name" = p_values->>'name', "address" = p_values->>'address', "city" = p_values->>'city',
        "publiclyListed" = (p_values->>'publiclyListed')::boolean, "photoUrl" = p_values->>'photoUrl',
        "designation" = CASE WHEN p_values ? 'designation' THEN p_values->>'designation' ELSE "designation" END,
        "yearBuilt" = CASE WHEN p_values ? 'yearBuilt' THEN (p_values->>'yearBuilt')::integer ELSE "yearBuilt" END
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'unit' THEN
      SELECT jsonb_build_object('address', "address", 'city', "city", 'rent', "rent", 'price', "price")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Unit"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='40001';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public."Listing"
        WHERE "organizationId" = p_organization_id AND "unitId" = p_record_id AND "status" = 'PUBLISHED'
          AND CASE WHEN "category" = 'SALE'
            THEN COALESCE("price", (p_values->>'price')::numeric, 0) <= 0
            ELSE COALESCE("rent", (p_values->>'rent')::numeric, 0) <= 0 END
      ) THEN
        RAISE EXCEPTION 'published_listing_amount_required' USING ERRCODE = '23514';
      END IF;
      UPDATE public."Unit" SET "address" = p_values->>'address', "city" = p_values->>'city',
        "rent" = (p_values->>'rent')::numeric, "price" = (p_values->>'price')::numeric
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'listing' THEN
      SELECT "unitId" INTO v_unit_id FROM public."Listing" WHERE id=p_record_id AND "organizationId"=p_organization_id;
      IF NOT FOUND THEN RETURN false; END IF;
      PERFORM 1 FROM public."Unit" WHERE id=v_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      SELECT jsonb_build_object('title',"title",'description',"description",'rent',"rent",'price',"price",'applicationDeadline',"applicationDeadline",'moveInDate',"moveInDate",'contactName',"contactName",'contactEmail',"contactEmail",'contactPhone',"contactPhone")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Listing"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='40001';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public."Listing" l JOIN public."Unit" u ON u.id=l."unitId" AND u."organizationId"=l."organizationId"
        WHERE l.id=p_record_id AND l."organizationId"=p_organization_id AND l.status='PUBLISHED'
          AND CASE WHEN l.category='SALE' THEN COALESCE(CASE WHEN p_values ? 'price' THEN (p_values->>'price')::numeric ELSE l.price END,u.price,0)<=0
          ELSE COALESCE(CASE WHEN p_values ? 'rent' THEN (p_values->>'rent')::numeric ELSE l.rent END,u.rent,0)<=0 END
      ) THEN RAISE EXCEPTION 'published_listing_amount_required' USING ERRCODE='23514'; END IF;
      UPDATE public."Listing" SET "title" = p_values->>'title', "description" = p_values->>'description',
        "seoTitle" = p_values->>'title', "seoDescription" = left(p_values->>'description', 160),
        "rent"=CASE WHEN p_values ? 'rent' THEN (p_values->>'rent')::numeric ELSE "rent" END,
        "price"=CASE WHEN p_values ? 'price' THEN (p_values->>'price')::numeric ELSE "price" END,
        "applicationDeadline"=CASE WHEN p_values ? 'applicationDeadline' THEN (p_values->>'applicationDeadline')::timestamp ELSE "applicationDeadline" END,
        "moveInDate"=CASE WHEN p_values ? 'moveInDate' THEN (p_values->>'moveInDate')::timestamp ELSE "moveInDate" END,
        "contactName"=CASE WHEN p_values ? 'contactName' THEN p_values->>'contactName' ELSE "contactName" END,
        "contactEmail"=CASE WHEN p_values ? 'contactEmail' THEN p_values->>'contactEmail' ELSE "contactEmail" END,
        "contactPhone"=CASE WHEN p_values ? 'contactPhone' THEN p_values->>'contactPhone' ELSE "contactPhone" END
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    ELSE
      RAISE EXCEPTION 'invalid_record_type' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action", "entityType", "entityId", "before", "after"
  ) VALUES (
    p_organization_id, p_user_id, 'user', p_user_id, 'update', p_record_type, p_record_id, v_before, p_values
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.current_person_application_detail(p_application_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', a."id",
    'status', a."status",
    'title', COALESCE(s."snapshot" #>> '{listing,title}', l."title"),
    'submittedAt', a."submittedAt",
    'address', u."address",
    'city', u."city",
    'isMainApplicant', mine."role" = 'MAIN_APPLICANT',
    'coApplicantCount', (SELECT count(*) FROM public."ApplicationMember" m WHERE m."applicationId"=a.id AND m.role='CO_APPLICANT'),
    'canWithdraw', mine."role" = 'MAIN_APPLICANT' AND a."status" NOT IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED')
      AND NOT EXISTS (
        SELECT 1 FROM public."Offer" o
        WHERE o."applicationId" = a."id" AND o."status" = 'SENT'
      ),
    'supplementRequest', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT e."comment" FROM public."ApplicationStatusEvent" e
      WHERE e."applicationId" = a."id" AND e."toStatus" = 'NEEDS_SUPPLEMENT'
      ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1
    ) END,
    'answers', CASE WHEN mine."role" = 'MAIN_APPLICANT'
      THEN s."snapshot" -> 'submittedPayload'
      ELSE NULL END
  )
  FROM public."Application" a
  JOIN public."ApplicationMember" mine
    ON mine."applicationId" = a."id" AND mine."personId" = public.current_app_person_id()
  JOIN public."Listing" l ON l."id" = a."listingId"
  JOIN public."Unit" u ON u."id" = l."unitId"
  LEFT JOIN public."ApplicationSnapshot" s ON s."applicationId" = a."id"
  WHERE a."id" = p_application_id AND a."organizationId" = public.current_app_organization_id()
  ORDER BY CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN 0 ELSE 1 END
  LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.change_contract_status(p_contract_id text, p_expected_status "ContractStatus", p_to_status "ContractStatus", p_comment text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_allowed boolean := false;
  v_user_id text := public.current_app_user_id();
BEGIN
  SELECT * INTO v_contract
  FROM public."Contract"
  WHERE "id" = p_contract_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_contract."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_contract."status" IS DISTINCT FROM p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END IF;

  -- Signing, activation, termination and move-out are protected by their
  -- specialized evidence/idempotency commands.
  IF p_to_status IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED', 'SIGNED', 'ACTIVE', 'TERMINATED', 'ENDED') THEN
    RAISE EXCEPTION 'dedicated_contract_command_required' USING ERRCODE = '55000';
  END IF;

  v_allowed := CASE v_contract."status"
    WHEN 'DRAFT' THEN p_to_status IN ('INTERNAL_REVIEW', 'APPROVED', 'ARCHIVED')
    WHEN 'INTERNAL_REVIEW' THEN p_to_status IN ('APPROVED', 'DRAFT')
    WHEN 'APPROVED' THEN p_to_status = 'DRAFT'
    WHEN 'SENT_FOR_SIGNING' THEN false
    WHEN 'PARTIALLY_SIGNED' THEN false
    WHEN 'ACTIVE' THEN p_to_status = 'RESCINDED'
    WHEN 'RESCINDED' THEN p_to_status = 'ARCHIVED'
    ELSE false
  END;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_contract_transition' USING ERRCODE = '22023';
  END IF;

  UPDATE public."Contract"
  SET
    "status" = p_to_status,
    "version" = "version" + 1
  WHERE "id" = p_contract_id;

  INSERT INTO public."ContractStatusEvent" (
    "contractId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_contract_id, v_contract."status", p_to_status, p_comment, v_user_id
  );

  PERFORM public.write_audit_event(
    v_contract."organizationId",
    'contract_status_changed',
    'contract',
    p_contract_id,
    jsonb_build_object('status', v_contract."status", 'version', v_contract."version"),
    jsonb_build_object('status', p_to_status, 'version', v_contract."version" + 1)
  );

  RETURN jsonb_build_object(
    'contractId', p_contract_id,
    'contractNumber', v_contract."contractNumber",
    'unitId', v_contract."unitId",
    'fromStatus', v_contract."status",
    'status', p_to_status,
    'version', v_contract."version" + 1
  );
END
$function$;

COMMIT;
