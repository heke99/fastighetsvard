BEGIN;

-- No message text, addresses, transport credentials or references to a live
-- outbox. The only possible outcome here is a simulated delivery receipt.
CREATE TABLE public."MailTrialBatch" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "organizationId" text NOT NULL REFERENCES public."Organization"(id) ON DELETE CASCADE,
  "actorId" text NOT NULL,
  "directPersonId" text,
  snapshot text NOT NULL CHECK (snapshot ~ '^[0-9a-f]{64}$'),
  paused boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("organizationId","actorId",snapshot)
);
CREATE TABLE public."MailTrialDelivery" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "batchId" uuid NOT NULL REFERENCES public."MailTrialBatch"(id) ON DELETE CASCADE,
  "personId" text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','portal')),
  fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN
    ('pending','processing','delivered','unknown','bounced','permanent','skipped')),
  attempts integer NOT NULL DEFAULT 0,
  "notBefore" timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease uuid, "leaseUntil" timestamptz, "claimedAt" timestamptz,
  history jsonb NOT NULL DEFAULT '[]',
  UNIQUE ("batchId","personId",channel)
);
CREATE INDEX "MailTrialDelivery_claim" ON public."MailTrialDelivery" ("batchId",status,"notBefore");
CREATE INDEX "MailTrialDelivery_rate" ON public."MailTrialDelivery" ("claimedAt") WHERE "claimedAt" IS NOT NULL;
ALTER TABLE public."MailTrialBatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MailTrialDelivery" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."MailTrialBatch",public."MailTrialDelivery" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,UPDATE ON public."MailTrialBatch",public."MailTrialDelivery" TO service_role;

CREATE FUNCTION public.mail_trial_command(p_org text,p_actor text,p_person text,p_command text,p_request jsonb)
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
  audience:=public.read_mail_trial_audience(p_org,p_actor,p_person);
  IF p_command='enqueue' THEN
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
      stamp:=clock_timestamp();
      SELECT greatest(0,20-count(*)) INTO budget FROM public."MailTrialDelivery" d
        JOIN public."MailTrialBatch" b ON b.id=d."batchId"
        WHERE b."organizationId"=p_org AND d."claimedAt">stamp-interval '1 second';
      lease_id:=gen_random_uuid();
      WITH candidates AS (
        SELECT id FROM public."MailTrialDelivery" WHERE "batchId"=batch.id
          AND status='pending' AND "notBefore"<=stamp ORDER BY "notBefore",id LIMIT budget FOR UPDATE SKIP LOCKED
      ), checked AS (
        SELECT d.id, (r IS NOT NULL AND d.fingerprint=encode(digest(r::text,'sha256'),'hex')) AS eligible
        FROM candidates c JOIN public."MailTrialDelivery" d ON d.id=c.id
        LEFT JOIN jsonb_array_elements(audience) r ON r->>'id'=d."personId"
      ), updated AS (
        UPDATE public."MailTrialDelivery" d SET
          status=CASE WHEN eligible THEN 'processing' ELSE 'skipped' END,
          lease=CASE WHEN eligible THEN lease_id END,
          "leaseUntil"=CASE WHEN eligible THEN stamp+interval '30 seconds' END,
          "claimedAt"=stamp,attempts=d.attempts+1,
          history=d.history||jsonb_build_object('time',stamp,'event',CASE WHEN eligible THEN 'claimed' ELSE 'scope_changed' END)
        FROM checked c WHERE c.id=d.id RETURNING d.status
      ) SELECT count(*) INTO claimed FROM updated WHERE status='processing';
    ELSIF p_command='receipt' THEN
      stamp:=clock_timestamp();
      outcome:=p_request->>'result';
      IF outcome IS NULL OR outcome NOT IN ('delivered','temporary','unknown','permanent','bounced') THEN
        RAISE EXCEPTION 'invalid_trial_result' USING ERRCODE='22023'; END IF;
      UPDATE public."MailTrialDelivery" SET
        status=CASE WHEN outcome='temporary' AND attempts<3 THEN 'pending'
                    WHEN outcome='temporary' THEN 'permanent' ELSE outcome END,
        "notBefore"=CASE WHEN outcome='temporary' THEN stamp+make_interval(secs=>power(2,attempts)) ELSE "notBefore" END,
        history=history||jsonb_build_object('time',stamp,'event',outcome,'providerId','trial/'||id::text),
        lease=NULL,"leaseUntil"=NULL
      WHERE "batchId"=batch.id AND lease=(p_request->>'lease')::uuid AND status='processing' AND "leaseUntil">stamp;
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
