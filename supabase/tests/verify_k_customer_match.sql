BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  receipt jsonb;
  addr text := org||'@example.invalid';
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org,'Test','Test');
  receipt := public.upsert_external_customer(org,'Test','One',addr,'12345',p_external_system=>'test',p_external_customer_id=>'A1');
  BEGIN
    PERFORM public.upsert_external_customer(org,'Test','Two',addr,p_external_system=>'test',p_external_customer_id=>'B2');
    RAISE EXCEPTION 'shared address rebound';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'customer_review_required' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.upsert_external_customer(org,'Test','One','new@example.invalid',p_external_system=>'test',p_external_customer_id=>'A1');
    RAISE EXCEPTION 'unconfirmed address silently accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'customer_review_required' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM public."ExternalReference" WHERE "organizationId"=org) <> 1
    OR NOT EXISTS (SELECT FROM public."Person" p WHERE p.id=receipt->>'personId' AND p.email=addr
      AND public.customer_search(p) ILIKE '%Test One%' AND public.customer_search(p) ILIKE '%A1%'
      AND public.customer_search(p) LIKE '%12345%') THEN RAISE EXCEPTION 'reference, contact or search mismatch'; END IF;
  PERFORM public.upsert_external_customer(org,'Test','Two',p_external_system=>'test',p_external_customer_id=>'B2');
  BEGIN
    PERFORM public.upsert_external_customer(org,'Test','One',addr,p_external_system=>'test',p_external_customer_id=>'B2');
    RAISE EXCEPTION 'address collision on previously empty contact';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'customer_review_required' THEN RAISE; END IF;
  END;
  UPDATE public."Person" SET "gdprAnonymizedAt"=now() WHERE id=receipt->>'personId';
  BEGIN
    PERFORM public.upsert_external_customer(org,'Test','One',addr,p_external_system=>'test',p_external_customer_id=>'A1');
    RAISE EXCEPTION 'anonymized person reused';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM <> 'customer_not_available' THEN RAISE; END IF;
  END;
END
$test$;
ROLLBACK;
