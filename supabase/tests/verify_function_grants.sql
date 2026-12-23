-- Strict function ACL regressions for FASTIGHET-001/002/004/008.
-- Run after verify_rls.sql. All test-local settings and data are rolled back.

BEGIN;

DO $sensitive_acl$
DECLARE
  v_signature text;
  v_function regprocedure;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.add_shared_maintenance_reply(text,text,text,text,text,text)',
    'public.add_shared_maintenance_reply_once(text,text,text,text,text,text,text)',
    'public.add_shared_maintenance_reply_once(text,text,text,text,text,text,text,boolean)',
    'public.provision_existing_supplier_portal(text,text,text,uuid,text)',
    'public.portal_person_export(text,text)',
    'public.register_contractor_work_order_photo(text,text,text,text,text,text,text,integer,text)',
    'public.sync_verified_auth_email_change()',
    'public.report_workspace(text,text,date,date,text,text,text,text,text,text,integer,integer,timestamptz)',
    'public.listing_media_revision(text)',
    'public.purge_retained_maintenance_document(text,text,text,boolean)',
    'public.claim_maintenance_mail(text,integer)',
    'public.claim_maintenance_mail(text,integer,boolean)',
    'public.claim_maintenance_mail(text,integer,boolean,boolean)',
    'public.claim_portal_mail(text,integer)',
    'public.enqueue_integration_sync_job(text,text,text,text)',
    'public.claim_integration_sync_job(text,text)',
    'public.claim_integration_sync_job(text,text,boolean)',
    'public.assert_integration_sync_claim(text,uuid)',
    'public.append_integration_sync_page(text,uuid,text,text,text,jsonb)',
    'public.fail_integration_sync_phase(text,uuid,text,text,boolean)',
    'public.execute_integration_sync_command(text,uuid,text,text,text,jsonb)',
    'public.finish_integration_sync_item(text,uuid,text,text,text)',
    'public.settle_integration_sync_job(text,uuid,text)',
    'public.resume_integration_sync_job(text,text,text)',
    'public.claim_listing_media_deletions(integer,text)',
    'public.finish_listing_media_deletion(text,uuid,boolean)',
    'public.protect_listing_stage(uuid)',
    'public.reconcile_listing_catalog_visibility(text,text[])',
    'public.begin_resumable_signing_delivery(text,text,text,uuid,text,text,timestamp)',
    'public.reconcile_unsigned_rental_reservations(integer)',
    'public.claim_listing_stage_cleanup(integer)',
    'public.finish_listing_stage_cleanup(uuid,uuid)',
    'public.write_audit_event(text,text,text,text,jsonb,jsonb,text,text,text)',
    'public.enqueue_outbox_event(text,text,text,text,text,jsonb,text)',
    'public.claim_outbox_jobs(text,integer,integer)',
    'public.dispatch_outbox_webhooks(integer)',
    'public.claim_inbound_accounting_webhooks(text,integer)',
    'public.finish_inbound_accounting_webhook(text,text,text,boolean)',
    'public.claim_idempotent_operation(text,text,text,text,text,text,integer)',
    'public.mark_idempotent_operation_uncertain(text,integer,jsonb,text)',
    'public.contract_type_for_unit(public."UnitType")',
    'public.expire_unsigned_rental_reservation(text,text)',
    'public.restore_rental_unit_after_signing_release(text,text)',
    'public.rental_period_is_current(timestamp,timestamp,timestamp)',
    'public.rental_period_is_current(timestamp,timestamp,timestamp,date)',
    'public.rental_occupancy_units(text,timestamptz,text,text)',
    'public.rental_occupancy_summary(text,text,text,text,timestamptz)',
    'public.admin_overview_counts(text,text,timestamptz)',
    'public.publish_contract_signing_source(text,text,text,jsonb)',
    'public.guard_contract_source_assets()',
    'public.prepare_contract_signing_package(text,text,text,text,jsonb)',
    'public.queue_internal_transfer(text)',
    'public.queue_accepted_internal_transfer()',
    'public.complete_internal_transfer(text,text,text,timestamp without time zone)',
    'public.guard_signing_package_immutable()',
    'public.guard_signing_storage_immutable()',
    'public.tenant_import_row_preview(text,jsonb,jsonb)',
    'public.preview_tenant_import_rows(text,text,jsonb)',
    'public.tenant_import_job_command(text,text,text,text,jsonb,integer)',
    'public.tenant_import_job_command(text,text,text,text,jsonb,integer,text)',
    'public.review_tenant_import_source(text,text,text,jsonb,text,integer,uuid)',
    'public.purge_expired_tenant_import_sources(integer)',
    'public.apply_sync_review_decision(text,text,text,boolean,text,text,jsonb,jsonb)',
    'public.apply_sync_review_decision(text,text,text,boolean,text,text,jsonb,jsonb,timestamp)',
    'public.operational_queue_health()',
    'public.create_portal_maintenance_request(text,text,uuid,jsonb)',
    'public.create_portal_maintenance_request(text,text,uuid,jsonb,boolean)',
    'public.create_api_maintenance_request(text,text,text,text,jsonb,boolean)',
    'public.create_admin_listing_once(text,text,text,text,text,jsonb)',
    'public.create_admin_property_once(text,text,text,jsonb)',
    'public.assign_maintenance_work_order(text,text,text,text,text,text,public."MaintenancePriority",text,timestamp without time zone,text)'
  ]
  LOOP
    v_function := pg_catalog.to_regprocedure(v_signature);
    IF v_function IS NULL THEN
      RAISE EXCEPTION 'sensitive_function_missing: %', v_signature;
    END IF;
    IF has_function_privilege('anon', v_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon_can_execute_sensitive_function: %', v_signature;
    END IF;
    IF has_function_privilege('authenticated', v_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated_can_execute_sensitive_function: %', v_signature;
    END IF;
    IF NOT has_function_privilege('service_role', v_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role_cannot_execute_sensitive_function: %', v_signature;
    END IF;
  END LOOP;
END;
$sensitive_acl$;

DO $all_sensitive_overloads$
DECLARE
  v_function record;
BEGIN
  FOR v_function IN
    SELECT p.oid, p.oid::regprocedure AS signature
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'write_audit_event',
        'enqueue_outbox_event',
        'claim_outbox_jobs',
        'dispatch_outbox_webhooks',
        'claim_idempotent_operation',
        'complete_idempotent_operation',
        'fail_idempotent_operation',
        'create_portal_maintenance_request',
        'assign_maintenance_work_order',
        'change_work_order_status',
        'rebook_work_order'
      )
  LOOP
    IF has_function_privilege('anon', v_function.oid, 'EXECUTE')
       OR has_function_privilege('authenticated', v_function.oid, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v_function.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'sensitive_overload_acl_invalid: %', v_function.signature;
    END IF;
  END LOOP;
END;
$all_sensitive_overloads$;

DO $anon_surface$
DECLARE
  v_unexpected text[];
BEGIN
  SELECT array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text)
  INTO v_unexpected
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prokind = 'f'
    AND has_function_privilege('anon', p.oid, 'EXECUTE');

  IF v_unexpected IS NOT NULL THEN
    RAISE EXCEPTION 'anon_public_function_surface_not_empty: %', v_unexpected;
  END IF;
END;
$anon_surface$;

DO $authenticated_allow_list$
DECLARE
  v_signature text;
  v_function regprocedure;
  v_expected oid[] := ARRAY[]::oid[];
  v_unexpected text[];
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.current_app_organization_id()',
    'public.current_app_person_id()',
    'public.current_app_user_id()',
    'public.note_entity_permission(public."NoteEntityType",text)',
    'public.app_has_permission(text)',
    'public.current_user_context()',
    'public.record_current_login(text)',
    'public.current_active_tenancy_summary()',
    'public.current_person_has_active_application(text)',
    'public.current_person_active_application_id(text)',
    'public.current_person_contract_catalog(text,public."ContractStatus"[],public."ContractPartyRole"[])',
    'public.current_person_active_application_count()',
    'public.current_person_application_catalog(public."ApplicationStatus"[],integer)',
    'public.current_person_application_detail(text)',
    'public.current_person_viewing_bookings(text,integer)',
    'public.run_admin_move_workflow(text,text,integer,jsonb)',
    'public.record_current_move_out_step(text,text,text,uuid)',
    'public.record_current_move_out_step(text,text,text,uuid,uuid)',
    'public.current_inspection_assignments(text[])',
    'public.assign_move_out_inspection(text,public."InspectionType",text,integer)',
    'public.current_inspection_work(integer,integer)',
    'public.record_assigned_inspection(text,public."InspectionType",integer,text)',
    'public.schedule_current_move_out_inspection(text,public."InspectionType",text,timestamptz,integer,uuid)',
    'public.run_admin_internal_transfer(text,text,integer,text,timestamp without time zone,text,text)',
    'public.current_admin_internal_transfers(integer,integer)',
    'public.change_listing_viewing_schedule(text,text,integer,text,text,text,timestamp without time zone,timestamp without time zone,text)',
    'public.schedule_listing_viewing(text,public."ViewingKind",timestamp without time zone,timestamp without time zone,integer,text)',
    'public.current_person_document_catalog(text)',
    'public.current_person_document_catalog_page(text,integer,integer,text,text)',
    'public.set_my_optional_notifications(boolean,boolean)',
    'public.update_my_contact_profile(text,jsonb,jsonb)',
    'public.update_my_saved_search(text,text,text,jsonb,timestamp without time zone)',
    'public.current_person_application_catalog_page(public."ApplicationStatus"[],integer,integer)',
    'public.current_person_viewing_booking_details(text,integer)',
    'public.current_person_inbox_page(text,integer,integer,boolean,text,text,text,boolean)',
    'public.current_person_inbox_context(text,text)',
    'public.current_contractor_work_order_calendar(date,date,integer,integer)',
    'public.current_person_application_prefill()',
    'public.preview_current_staff_message(text,boolean)',
    'public.preview_current_staff_message(text,boolean,integer)',
    'public.preview_current_staff_message(text,boolean,integer,text)',
    'public.preview_current_staff_message(text,boolean,integer,text,text,text)',
    'public.send_current_staff_message(text,text,text,boolean,text,text)',
    'public.send_current_staff_message(text,text,text,boolean,text,text,text)',
    'public.current_staff_message_history(integer,integer)',
    'public.current_staff_invoice_work_order(text,public."WorkOrderStatus",text)',
    'public.create_current_maintenance_work_order(text,text,text,text,public."MaintenancePriority",text,timestamp,uuid)',

    'public.current_staff_maintenance_queue(jsonb,integer,integer)',
    'public.acknowledge_current_staff_maintenance(text,text[],text)',
    'public.set_current_staff_maintenance_due_date(text,date,integer)',
    'public.resolve_guest_maintenance_location(text,text,text,timestamp without time zone,boolean)',
    'public.queue_guest_maintenance_reply(text,text,uuid)',
    'public.app_can_read_application_member(text,text)',
    'public.app_can_read_contract_party(text,text)',
    'public.submit_application_supplement(text,text,text)',
    'public.current_contract_signing_source(text)',
    'public.current_contract_signing_statuses(text[])',
    'public.finalize_contract_signing_source(text,text)',
    'public.extend_partial_contract_signing(text,text)',
    'public.close_partial_contract_signing(text,text,text)',
    'public.purge_retired_webhook_payloads(date)',
    'public.create_application_coapplicant_invite(text,text)',
    'public.accept_application_coapplicant_invite(text)',
    'public.verify_contract_source_signing_challenge(text,text,text,text,text,text)',
    'public.current_person_upcoming_viewings(integer)',
    'public.toggle_favorite(text)',
    'public.set_favorite(text,boolean)',
    'public.submit_rental_application(text,text,jsonb,text,text)',
    'public.withdraw_rental_application(text,text,text)',
    'public.withdraw_rental_application(text,text,text,jsonb,uuid)',
    'public.create_viewing_booking(text,text,text)',
    'public.cancel_viewing_booking(text,text)',
    'public.accept_rental_offer(text,text,timestamp without time zone,text,text)',
    'public.decline_rental_offer(text,text,text,text)',
    'public.request_contract_termination(text,text,timestamp without time zone,text,boolean,text,text,text)',
    'public.cancel_requested_contract_termination(text,integer,text)',
    'public.verify_signing_challenge(text,text,text,text,text)',
    'public.change_application_status(text,public."ApplicationStatus",public."ApplicationStatus",text)',
    'public.change_listing_status(text,public."ListingStatus",public."ListingStatus")',
    'public.current_listing_publication_readiness(text)',
    'public.delete_listing_media_once(text,text[])',
    'public.update_listing_media_caption_versioned(text,integer,text)',
    'public.confirm_move_in_plan(text,timestamp,timestamptz,text,text)',
    'public.review_current_rental_offer(text)',
    'public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp,numeric,integer)',
    'public.change_listing_status_versioned(text,public."ListingStatus",public."ListingStatus",timestamp)',
    'public.change_listing_status_versioned(text,public."ListingStatus",public."ListingStatus",timestamp,text)',
    'public.change_listing_status_once(text,public."ListingStatus",public."ListingStatus",timestamp,text,uuid)',
    'public.complete_unit_listings(text,text)',
    'public.change_contract_status(text,public."ContractStatus",public."ContractStatus",text)',
    'public.create_contract_version(text,jsonb,text,integer)',
    'public.activate_signed_contract(text,text,text)'
  ]
  LOOP
    v_function := pg_catalog.to_regprocedure(v_signature);
    IF v_function IS NULL THEN
      RAISE EXCEPTION 'authenticated_rpc_missing: %', v_signature;
    END IF;
    IF NOT has_function_privilege('authenticated', v_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated_rpc_not_executable: %', v_signature;
    END IF;
    v_expected := array_append(v_expected, v_function::oid);
  END LOOP;

  SELECT array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text)
  INTO v_unexpected
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prokind = 'f'
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND NOT (p.oid = ANY(v_expected));

  IF v_unexpected IS NOT NULL THEN
    RAISE EXCEPTION 'unexpected_authenticated_function_acl: %', v_unexpected;
  END IF;
END;
$authenticated_allow_list$;

DO $service_surface$
DECLARE
  v_missing text[];
  v_function oid;
  -- These commands derive both organization and actor from an authenticated
  -- session; service_role must not be a second caller path.
  v_session_only oid[] := ARRAY[
    'public.record_current_move_out_step(text,text,text,uuid)'::regprocedure::oid,
    'public.record_current_move_out_step(text,text,text,uuid,uuid)'::regprocedure::oid,
    'public.current_inspection_assignments(text[])'::regprocedure::oid,
    'public.assign_move_out_inspection(text,public."InspectionType",text,integer)'::regprocedure::oid,
    'public.current_inspection_work(integer,integer)'::regprocedure::oid,
    'public.record_assigned_inspection(text,public."InspectionType",integer,text)'::regprocedure::oid,
    'public.eligible_inspectors(text)'::regprocedure::oid,
    'public.schedule_current_move_out_inspection(text,public."InspectionType",text,timestamptz,integer,uuid)'::regprocedure::oid,
    'public.current_listing_publication_readiness(text)'::regprocedure::oid,
    'public.delete_listing_media_once(text,text[])'::regprocedure::oid,
    'public.update_listing_media_caption_versioned(text,integer,text)'::regprocedure::oid,
    'public.change_listing_status_once(text,public."ListingStatus",public."ListingStatus",timestamp,text,uuid)'::regprocedure::oid,
    'public.current_person_active_application_id(text)'::regprocedure::oid,
    'public.confirm_move_in_plan(text,timestamp,timestamptz,text,text)'::regprocedure::oid,
    'public.review_current_rental_offer(text)'::regprocedure::oid,
    'public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp,numeric,integer)'::regprocedure::oid,
    'public.submit_application_supplement(text,text,text)'::regprocedure::oid,
    'public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp)'::regprocedure::oid,
    'public.current_staff_maintenance_queue(jsonb,integer,integer)'::regprocedure::oid,
    'public.acknowledge_current_staff_maintenance(text,text[],text)'::regprocedure::oid,
    'public.set_current_staff_maintenance_due_date(text,date,integer)'::regprocedure::oid,
    'public.resolve_guest_maintenance_location(text,text,text,timestamp without time zone,boolean)'::regprocedure::oid,
    'public.queue_guest_maintenance_reply(text,text,uuid)'::regprocedure::oid,
    'public.preview_current_staff_message(text,boolean)'::regprocedure::oid,
    'public.preview_current_staff_message(text,boolean,integer)'::regprocedure::oid,
    'public.preview_current_staff_message(text,boolean,integer,text)'::regprocedure::oid,
    'public.set_my_optional_notifications(boolean,boolean)'::regprocedure::oid,
    'public.update_my_contact_profile(text,jsonb,jsonb)'::regprocedure::oid,
    'public.preview_current_staff_message(text,boolean,integer,text,text,text)'::regprocedure::oid,
    'public.send_current_staff_message(text,text,text,boolean,text,text)'::regprocedure::oid,
    'public.send_current_staff_message(text,text,text,boolean,text,text,text)'::regprocedure::oid,
    'public.current_staff_message_history(integer,integer)'::regprocedure::oid,
    'public.current_staff_invoice_work_order(text,public."WorkOrderStatus",text)'::regprocedure::oid,
    'public.change_listing_viewing_schedule(text,text,integer,text,text,text,timestamp without time zone,timestamp without time zone,text)'::regprocedure::oid,
    'public.create_current_maintenance_work_order(text,text,text,text,public."MaintenancePriority",text,timestamp,uuid)'::regprocedure::oid,
    -- Internal helpers have no external caller, including service_role.
    'public.serialize_unit_number_change()'::regprocedure::oid,
    'public.same_import_contract(jsonb,jsonb)'::regprocedure::oid,
    'public.apply_contract_group(text,text,jsonb)'::regprocedure::oid,
    'public.registration_identity(text,text,text,text,text)'::regprocedure::oid,
    'public.allocate_contract_number(text,text)'::regprocedure::oid,
    'public.staff_message_review_rows(text,boolean,text)'::regprocedure::oid,
    'public.review_staff_dwellings(text,boolean,text)'::regprocedure::oid,
    'public.archive_application_status_receipt()'::regprocedure::oid,
    'public.archive_listing_status_receipt()'::regprocedure::oid,
    'public.clear_maintenance_follow_up()'::regprocedure::oid,
    'public.maintenance_follow_up_managers(text)'::regprocedure::oid,
    'public.guard_rental_application_reentry()'::regprocedure::oid,
    'public.rental_application_blocking_id(text,text,text,text,text)'::regprocedure::oid,
    'public.rental_application_is_pending(public."ApplicationStatus")'::regprocedure::oid,
    'public.staff_message_recipients(text,boolean)'::regprocedure::oid,
    'public.staff_message_recipients(text,boolean,text)'::regprocedure::oid,
    'public.fill_viewing_waitlist(text)'::regprocedure::oid,
    'public.apply_tenant_import_row(text,text,jsonb)'::regprocedure::oid
  ];
BEGIN
  FOREACH v_function IN ARRAY v_session_only LOOP
    IF has_function_privilege('service_role', v_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role_can_execute_session_only_function: %', v_function::regprocedure;
    END IF;
  END LOOP;
  SELECT array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text)
  INTO v_missing
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prokind = 'f'
    AND NOT (p.oid = ANY(v_session_only))
    AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'service_role_function_acl_incomplete: %', v_missing;
  END IF;
END;
$service_surface$;

DO $function_modes$
DECLARE
  v_security_definer boolean;
  v_config text[];
BEGIN
  SELECT p.prosecdef, p.proconfig INTO v_security_definer, v_config
  FROM pg_catalog.pg_proc p
  WHERE p.oid = 'public.write_audit_event(text,text,text,text,jsonb,jsonb,text,text,text)'::regprocedure;
  IF v_security_definer THEN
    RAISE EXCEPTION 'write_audit_event_must_be_security_invoker';
  END IF;
  IF array_to_string(v_config, ',') NOT LIKE '%search_path=pg_catalog, public, auth, extensions, pg_temp%' THEN
    RAISE EXCEPTION 'write_audit_event_search_path_not_locked';
  END IF;

  SELECT p.prosecdef, p.proconfig INTO v_security_definer, v_config
  FROM pg_catalog.pg_proc p
  WHERE p.oid = 'public.enqueue_outbox_event(text,text,text,text,text,jsonb,text)'::regprocedure;
  IF v_security_definer THEN
    RAISE EXCEPTION 'enqueue_outbox_event_must_be_security_invoker';
  END IF;
  IF array_to_string(v_config, ',') NOT LIKE '%search_path=pg_catalog, public, auth, extensions, pg_temp%' THEN
    RAISE EXCEPTION 'enqueue_outbox_event_search_path_not_locked';
  END IF;

  SELECT p.prosecdef, p.proconfig INTO v_security_definer, v_config
  FROM pg_catalog.pg_proc p
  WHERE p.oid = 'public.claim_idempotent_operation(text,text,text,text,text,text,integer)'::regprocedure;
  IF NOT v_security_definer THEN
    RAISE EXCEPTION 'claim_idempotent_operation_must_remain_security_definer';
  END IF;
  IF array_to_string(v_config, ',') NOT LIKE '%search_path=pg_catalog, public, auth, extensions, pg_temp%' THEN
    RAISE EXCEPTION 'claim_idempotent_operation_search_path_not_locked';
  END IF;
END;
$function_modes$;

DO $null_actor_guard$
DECLARE
  v_message text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000000"}',
    true
  );

  BEGIN
    PERFORM *
    FROM public.claim_idempotent_operation(
      'regression-organization',
      'person',
      NULL,
      'regression-null-actor',
      'regression-null-actor-key',
      'regression-null-actor-hash',
      60
    );
    RAISE EXCEPTION 'null_actor_was_accepted';
  EXCEPTION
    WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message <> 'actor_mismatch' THEN
        RAISE EXCEPTION 'null_actor_wrong_error: %', v_message;
      END IF;
  END;
END;
$null_actor_guard$;

DO $default_privileges$
DECLARE
  v_migration_owner oid;
  v_unsafe integer;
  v_service integer;
BEGIN
  SELECT proowner INTO STRICT v_migration_owner
  FROM pg_catalog.pg_proc
  WHERE oid = 'public.write_audit_event(text,text,text,text,jsonb,jsonb,text,text,text)'::regprocedure;

  -- Supabase also maintains defaults for its managed role. Check the role
  -- that owns the application migrations and test all existing functions above.
  SELECT count(*) INTO v_unsafe
  FROM pg_catalog.pg_default_acl d
  JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
  CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) acl
  LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
  WHERE n.nspname = 'public'
    AND d.defaclrole = v_migration_owner
    AND d.defaclobjtype = 'f'
    AND acl.privilege_type = 'EXECUTE'
    AND (acl.grantee = 0 OR r.rolname IN ('anon', 'authenticated'));

  IF v_unsafe <> 0 THEN
    RAISE EXCEPTION 'unsafe_default_function_execute_privileges: %', v_unsafe;
  END IF;

  SELECT count(*) INTO v_service
  FROM pg_catalog.pg_default_acl d
  JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
  CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) acl
  JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
  WHERE n.nspname = 'public'
    AND d.defaclrole = v_migration_owner
    AND d.defaclobjtype = 'f'
    AND acl.privilege_type = 'EXECUTE'
    AND r.rolname = 'service_role';

  IF v_service = 0 THEN
    RAISE EXCEPTION 'service_role_default_function_execute_missing';
  END IF;
END;
$default_privileges$;

SELECT 'strict_function_grant_verification_ok' AS result;

ROLLBACK;
