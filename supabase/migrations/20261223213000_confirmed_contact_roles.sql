BEGIN;
-- Mark only roles created by a deliberate contact assignment. Never turn
-- inferred billing matches into confirmed tenants or alter a contract.
DO $change$
DECLARE
  definition text;
  anchor text;
BEGIN
  definition := pg_get_functiondef('public.import_contacts_only(text,text,jsonb,text)'::regprocedure);
  anchor := 'UPDATE public."ExternalReference" SET metadata=coalesce(metadata,';
  IF position(anchor in definition)=0 THEN RAISE EXCEPTION 'unexpected_contact_import'; END IF;
  EXECUTE replace(definition,anchor,$extra$
    IF coalesce(v_row.item->>'propertyChoice','auto') NOT IN ('auto','none') THEN
      INSERT INTO public."PersonRole"(id,"personId",role)
        VALUES ('property-contact:'||v_person,v_person,'TENANT')
        ON CONFLICT ("personId",role) DO NOTHING;
    END IF;
    $extra$||anchor);

  definition := pg_get_functiondef('public.assign_contact_property(text,text,text,text,text)'::regprocedure);
  anchor := 'perform public.write_audit_event(p_org,''contact_property_changed''';
  IF position(anchor in definition)=0 THEN RAISE EXCEPTION 'unexpected_contact_assignment'; END IF;
  EXECUTE replace(definition,anchor,$extra$
    IF p_choice NOT IN ('auto','none') THEN
      INSERT INTO public."PersonRole"(id,"personId",role)
        VALUES ('property-contact:'||p_person,p_person,'TENANT')
        ON CONFLICT ("personId",role) DO NOTHING;
    ELSE
      DELETE FROM public."PersonRole" pr
      WHERE pr.id='property-contact:'||p_person AND pr."personId"=p_person AND pr.role='TENANT'
        AND NOT EXISTS (SELECT FROM public."ContractParty" cp
          WHERE cp."personId"=p_person AND cp.role IN ('TENANT','CO_TENANT'));
    END IF;
    $extra$||anchor);
END $change$;
COMMIT;
