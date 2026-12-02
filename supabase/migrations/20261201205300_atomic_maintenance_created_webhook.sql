BEGIN;

CREATE FUNCTION public.queue_maintenance_created_webhook()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF current_setting('faddebo.transactional_maintenance_create',true) IS NOT DISTINCT FROM 'on' THEN
    PERFORM public.queue_maintenance_status_webhook(NEW."organizationId",
      'evt_maintenance_created_'||NEW.id,'maintenance_request.created',
      jsonb_build_object('maintenanceRequestId',NEW.id,'requestNumber',NEW."requestNumber",'title',NEW.title));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_maintenance_created_webhook() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_maintenance_created_webhook() TO service_role;
CREATE TRIGGER maintenance_created_webhook AFTER INSERT ON public."MaintenanceRequest"
FOR EACH ROW EXECUTE FUNCTION public.queue_maintenance_created_webhook();

CREATE FUNCTION public.create_portal_maintenance_request(
  p_organization_id text, p_person_id text, p_operation_id uuid, p_payload jsonb, p_transactional_webhook boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.assert_service_role();
  PERFORM set_config('faddebo.transactional_maintenance_create',CASE WHEN p_transactional_webhook THEN 'on' ELSE 'off' END,true);
  RETURN public.create_portal_maintenance_request(p_organization_id,p_person_id,p_operation_id,p_payload);
END;
$$;
REVOKE ALL ON FUNCTION public.create_portal_maintenance_request(text,text,uuid,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_portal_maintenance_request(text,text,uuid,jsonb,boolean) TO service_role;

CREATE FUNCTION public.create_api_maintenance_request(
  p_organization_id text, p_api_key_id text, p_idempotency_key text, p_request_hash text, p_payload jsonb, p_transactional_webhook boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.assert_service_role();
  PERFORM set_config('faddebo.transactional_maintenance_create',CASE WHEN p_transactional_webhook THEN 'on' ELSE 'off' END,true);
  RETURN public.create_api_maintenance_request(p_organization_id,p_api_key_id,p_idempotency_key,p_request_hash,p_payload);
END;
$$;
REVOKE ALL ON FUNCTION public.create_api_maintenance_request(text,text,text,text,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_api_maintenance_request(text,text,text,text,jsonb,boolean) TO service_role;

COMMIT;
