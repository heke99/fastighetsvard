BEGIN;

ALTER TABLE public."ImportJob" ADD COLUMN "finishReason" text
  CHECK ("finishReason" IN ('operator', 'source_expired'));

CREATE FUNCTION public.capture_tenant_import_finish_reason()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD."importType" = 'tenants' AND OLD.status = 'RUNNING' AND NEW.status = 'FAILED'
    AND OLD."sourceRows" IS NOT NULL AND NEW."sourceRows" IS NULL THEN
    NEW."finishReason" := CASE WHEN OLD."sourceExpiresAt" <= NEW."finishedAt"
      THEN 'source_expired' ELSE 'operator' END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.capture_tenant_import_finish_reason() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_tenant_import_finish_reason() TO service_role;
CREATE TRIGGER tenant_import_finish_reason BEFORE UPDATE OF status ON public."ImportJob"
FOR EACH ROW EXECUTE FUNCTION public.capture_tenant_import_finish_reason();

COMMIT;
