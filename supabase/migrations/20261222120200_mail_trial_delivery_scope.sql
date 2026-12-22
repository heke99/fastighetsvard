BEGIN;

-- Viewing or pausing a batch must still work when later imports push
-- the organization over the audience limit. No address scan is needed.
CREATE OR REPLACE FUNCTION public.assert_mail_trial_actor(p_org text,p_actor text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id=ur."roleId" AND r.slug='superadmin' AND r."isSystem"
      AND (r."organizationId" IS NULL OR r."organizationId"=p_org)
    JOIN public."RolePermission" rp ON rp."roleId"=r.id AND rp.permission='*'
    WHERE u."organizationId"=p_org AND u.id=p_actor AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL AND u."emailVerifiedAt" IS NOT NULL
  ) THEN RAISE EXCEPTION 'trial_not_allowed' USING ERRCODE='42501'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_mail_trial_actor(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assert_mail_trial_actor(text,text) TO service_role;

-- This read model has no permission to initiate email or portal delivery. The
-- caller also checks trial switches. A test address does not imply consent.
CREATE OR REPLACE FUNCTION public.read_mail_trial_audience(p_org text,p_actor text,p_person text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET enable_nestloop=off SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_mail_trial_actor(p_org,p_actor);
  -- Group once instead of performing one correlated scan for each candidate,
  -- including when the import and this read happen before ANALYZE runs.
  WITH mailbox_counts AS MATERIALIZED (
    SELECT lower(btrim(email)) mailbox, count(*) > 1 AS shared
    FROM public."Person"
    WHERE "organizationId"=p_org AND lower(btrim(email)) ~ '^[a-z0-9._+-]+@example[.]invalid$'
    GROUP BY lower(btrim(email))
  ), accounts AS MATERIALIZED (
    SELECT "personId" pid, encode(sha256(convert_to(jsonb_agg(id ORDER BY id)::text,'UTF8')),'hex') account_key FROM public."User"
    WHERE "organizationId"=p_org AND "isActive" AND "emailVerifiedAt" IS NOT NULL
      AND "personId" IS NOT NULL GROUP BY "personId"
  ), imported AS MATERIALIZED (
    SELECT item->>'personId' pid,jsonb_agg(DISTINCT j.id ORDER BY j.id) jobs
    FROM public."ImportJob" j CROSS JOIN LATERAL
      jsonb_array_elements(CASE WHEN jsonb_typeof(j."rowResults")='array' THEN j."rowResults" ELSE '[]'::jsonb END) item
    WHERE j."organizationId"=p_org AND (
       (j."importType"='contacts' AND j.status='COMPLETED'
         AND coalesce(item->>'status','created') IN ('created','updated','unchanged'))
       OR (j."importType"='tenants' AND j.status IN ('COMPLETED','COMPLETED_WITH_ERRORS')
         AND item->>'status'='created' AND EXISTS (
           SELECT FROM public."Contract" c JOIN public."ContractParty" cp ON cp."contractId"=c.id
           WHERE c."organizationId"=p_org AND c.id=item->>'contractId' AND cp."personId"=item->>'personId'
             AND cp.role IN ('TENANT','CO_TENANT') AND public.current_tenancy(c)))
      )
      AND (p_person IS NULL OR item->>'personId'=p_person)
    GROUP BY item->>'personId'
  ), tenancies AS MATERIALIZED (
    SELECT cp."personId" pid,jsonb_agg(jsonb_build_object('property',u."propertyId",'building',u."buildingId",
      'address',pr.address,'label',b.name,'unit',u.id,'contract',c.id) ORDER BY c.id) homes
    FROM public."ContractParty" cp
    JOIN public."Contract" c ON c.id=cp."contractId" AND c."organizationId"=p_org
    JOIN public."Unit" u ON u.id=c."unitId" AND u."organizationId"=p_org
    JOIN public."Property" pr ON pr.id=u."propertyId" AND pr."organizationId"=p_org
    LEFT JOIN public."Building" b ON b.id=u."buildingId" AND b."propertyId"=pr.id AND b."organizationId"=p_org
    WHERE cp.role IN ('TENANT','CO_TENANT') AND public.current_tenancy(c)
      AND (p_person IS NULL OR cp."personId"=p_person)
    GROUP BY cp."personId"
  ), sample AS (
    SELECT p.id, concat_ws(' ',p."firstName",p."lastName") name,lower(btrim(p.email)) email,
      p."optionalNotificationsEnabled" AS optional, coalesce(i.jobs,'[]') AS imports, coalesce(t.homes,'[]') AS homes,
      a.pid IS NOT NULL AS portal, a.account_key AS "accountKey", m.shared
    FROM public."Person" p JOIN mailbox_counts m ON m.mailbox=lower(btrim(p.email))
    LEFT JOIN accounts a ON a.pid=p.id
    LEFT JOIN imported i ON i.pid=p.id LEFT JOIN tenancies t ON t.pid=p.id
    WHERE p."organizationId"=p_org AND (p_person IS NULL OR p.id=p_person)
      AND NOT p."protectedIdentity" AND p."gdprAnonymizedAt" IS NULL
      AND (i.pid IS NOT NULL OR t.pid IS NOT NULL)
    ORDER BY p.id LIMIT 2001
  ) SELECT coalesce(jsonb_agg(sample ORDER BY id),'[]') INTO result FROM sample;
  IF jsonb_array_length(result)>2000 THEN RAISE EXCEPTION 'trial_limit' USING ERRCODE='22023'; END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.read_mail_trial_audience(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_mail_trial_audience(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.mail_trial_exclusion(person jsonb,channel text,fingerprint text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN person IS NULL THEN 'not_eligible'
    WHEN person->>'optional' IS DISTINCT FROM 'true' THEN 'opted_out'
    WHEN channel='email' AND person->>'shared' IS DISTINCT FROM 'false' THEN 'address_shared'
    WHEN channel='portal' AND person->>'portal' IS DISTINCT FROM 'true' THEN 'account_missing'
    WHEN fingerprint IS DISTINCT FROM encode(sha256(convert_to(person::text,'UTF8')),'hex') THEN 'scope_changed'
  END
$$;
REVOKE ALL ON FUNCTION public.mail_trial_exclusion(jsonb,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mail_trial_exclusion(jsonb,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.mail_trial_command(p_org text,p_actor text,p_person text,p_command text,p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,extensions,pg_temp AS $$
DECLARE
  audience jsonb;
  batch public."MailTrialBatch"%ROWTYPE;
  budget integer;
  lease_id uuid;
  claimed integer := 0;
  copied integer;
  stamp timestamptz;
  outcome text;
  summary jsonb;
BEGIN
  -- Same permission, tenant and synthetic-address restrictions at each stage.
  -- Check identity before taking a job lock. For delivery, refresh the
  -- snapshot after waiting on either the job or the organization rate lock.
  PERFORM public.assert_mail_trial_actor(p_org,p_actor);
  IF p_command='enqueue' THEN
    audience:=public.read_mail_trial_audience(p_org,p_actor,p_person);
    IF jsonb_typeof(p_request->'copies') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_request->'copies') NOT BETWEEN 1 AND 4000
      OR p_request->>'snapshot' IS NULL OR p_request->>'snapshot' !~ '^[0-9a-f]{64}$'
      THEN RAISE EXCEPTION 'invalid_trial_plan' USING ERRCODE='22023'; END IF;
    INSERT INTO public."MailTrialBatch" ("organizationId","actorId","directPersonId",snapshot)
      VALUES (p_org,p_actor,p_person,p_request->>'snapshot')
      ON CONFLICT ("organizationId","actorId",snapshot) DO NOTHING RETURNING * INTO batch;
    IF FOUND THEN
      INSERT INTO public."MailTrialDelivery" ("batchId","personId",channel,fingerprint)
        SELECT batch.id,r->>'id',copy->>'channel',encode(digest(r::text,'sha256'),'hex')
          FROM jsonb_array_elements(p_request->'copies') copy
          JOIN jsonb_array_elements(audience) r ON r->>'id'=copy->'person'->>'id'
          WHERE r=copy->'person' AND r->>'optional'='true'
            AND ((copy->>'channel'='email' AND r->>'shared'='false')
              OR (copy->>'channel'='portal' AND r->>'portal'='true'));
      GET DIAGNOSTICS copied=ROW_COUNT;
      IF copied<>jsonb_array_length(p_request->'copies') THEN
        RAISE EXCEPTION 'trial_review_changed' USING ERRCODE='PT409'; END IF;
    ELSE
      SELECT * INTO STRICT batch FROM public."MailTrialBatch" WHERE "organizationId"=p_org AND "actorId"=p_actor
        AND "directPersonId" IS NOT DISTINCT FROM p_person AND snapshot=p_request->>'snapshot';
    END IF;
  ELSE
    SELECT * INTO STRICT batch FROM public."MailTrialBatch" WHERE id=(p_request->>'id')::uuid
      AND "organizationId"=p_org AND "actorId"=p_actor AND "directPersonId" IS NOT DISTINCT FROM p_person FOR UPDATE;
    IF p_command IN ('pause','resume') THEN
      UPDATE public."MailTrialBatch" SET paused=(p_command='pause') WHERE id=batch.id RETURNING * INTO batch;
    ELSIF p_command='claim' AND NOT batch.paused THEN
      -- A short, organization-scoped lock protects the rolling 20/second
      -- simulation budget without touching live worker leases or limits.
      PERFORM pg_advisory_xact_lock(hashtextextended('mail-trial:'||p_org,0));
      audience:=public.read_mail_trial_audience(p_org,p_actor,p_person);
      stamp:=clock_timestamp();
      SELECT greatest(0,20-count(*)) INTO budget FROM public."MailTrialDelivery" d
        JOIN public."MailTrialBatch" b ON b.id=d."batchId"
        WHERE b."organizationId"=p_org AND d."claimedAt">stamp-interval '1 second';
      lease_id:=gen_random_uuid();
      WITH candidates AS (
        SELECT id FROM public."MailTrialDelivery" WHERE "batchId"=batch.id
          AND status='pending' AND "notBefore"<=stamp ORDER BY "notBefore",id LIMIT budget FOR UPDATE SKIP LOCKED
      ), checked AS (
        SELECT d.id, public.mail_trial_exclusion(r,d.channel,d.fingerprint) AS reason
        FROM candidates c JOIN public."MailTrialDelivery" d ON d.id=c.id
        LEFT JOIN jsonb_array_elements(audience) r ON r->>'id'=d."personId"
      ), updated AS (
        UPDATE public."MailTrialDelivery" d SET
          status=CASE WHEN reason IS NULL THEN 'processing' ELSE 'skipped' END,
          lease=CASE WHEN reason IS NULL THEN lease_id END,
          "leaseUntil"=CASE WHEN reason IS NULL THEN stamp+interval '30 seconds' END,
          "claimedAt"=stamp,attempts=d.attempts+1,
          history=d.history||jsonb_build_object('time',stamp,'event',coalesce(reason,'claimed'))
        FROM checked c WHERE c.id=d.id RETURNING d.status
      ) SELECT count(*) INTO claimed FROM updated WHERE status='processing';
    ELSIF p_command='receipt' THEN
      audience:=public.read_mail_trial_audience(p_org,p_actor,p_person);
      stamp:=clock_timestamp();
      outcome:=p_request->>'result';
      IF outcome IS NULL OR outcome NOT IN ('delivered','temporary','unknown','permanent','bounced') THEN
        RAISE EXCEPTION 'invalid_trial_result' USING ERRCODE='22023'; END IF;
      -- The simulation performs its transport at receipt time. Do not
      -- apply this rule to a real provider acknowledgement after dispatch.
      WITH checked AS (
        SELECT d.id,public.mail_trial_exclusion(r,d.channel,d.fingerprint) reason
        FROM public."MailTrialDelivery" d
        LEFT JOIN jsonb_array_elements(audience) r ON r->>'id'=d."personId"
        WHERE d."batchId"=batch.id AND d.lease=(p_request->>'lease')::uuid
          AND d.status='processing' AND d."leaseUntil">stamp
      )
      UPDATE public."MailTrialDelivery" d SET
        status=CASE WHEN reason IS NOT NULL THEN 'skipped'
                    WHEN outcome='temporary' AND attempts<3 THEN 'pending'
                    WHEN outcome='temporary' THEN 'permanent' ELSE outcome END,
        "notBefore"=CASE WHEN outcome='temporary' AND reason IS NULL THEN stamp+make_interval(secs=>power(2,attempts)) ELSE "notBefore" END,
        history=history||CASE WHEN reason IS NOT NULL THEN jsonb_build_object('time',stamp,'event',reason)
          ELSE jsonb_build_object('time',stamp,'event',outcome,'providerId','trial/'||d.id::text) END,
        lease=NULL,"leaseUntil"=NULL
      FROM checked WHERE d.id=checked.id;
    ELSIF p_command IS NULL OR p_command NOT IN ('claim','status') THEN
      RAISE EXCEPTION 'invalid_trial_command' USING ERRCODE='22023';
    END IF;
    -- After a crash the outcome is unknown. Never turn it back into pending.
    UPDATE public."MailTrialDelivery" SET status='unknown',lease=NULL,"leaseUntil"=NULL,
      history=history||jsonb_build_object('time',clock_timestamp(),'event','lease_expired')
      WHERE "batchId"=batch.id AND status='processing' AND "leaseUntil"<=clock_timestamp();
  END IF;

  SELECT jsonb_build_object('id',batch.id,'paused',batch.paused,'claimed',claimed,'lease',lease_id,
    'pending',count(*) FILTER(WHERE status='pending'),'processing',count(*) FILTER(WHERE status='processing'),
    'delivered',count(*) FILTER(WHERE status='delivered'),'unknown',count(*) FILTER(WHERE status='unknown'),
    'skipped',count(*) FILTER(WHERE status='skipped'),'bounced',count(*) FILTER(WHERE status='bounced'),
    'permanent',count(*) FILTER(WHERE status='permanent'),
    'ageSeconds',greatest(0,floor(extract(epoch FROM coalesce(
      CASE WHEN count(*) FILTER(WHERE status IN ('pending','processing'))=0
        THEN max((history->-1->>'time')::timestamptz) END,clock_timestamp())-batch."createdAt"))))
    INTO summary FROM public."MailTrialDelivery" WHERE "batchId"=batch.id;
  RETURN summary;
END;
$$;
REVOKE ALL ON FUNCTION public.mail_trial_command(text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mail_trial_command(text,text,text,text,jsonb) TO service_role;
COMMIT;
