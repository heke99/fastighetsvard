BEGIN;

CREATE FUNCTION public.portal_person_export(p_organization_id text, p_person_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'person', to_jsonb(person) - 'notes' || jsonb_build_object(
      'roles', ARRAY(SELECT r.role FROM public."PersonRole" r WHERE r."personId" = person.id ORDER BY r.role)
    ),
    'applications', ARRAY(
      SELECT jsonb_build_object(
        'id', a.id, 'listingId', a."listingId", 'status', a.status,
        'submittedAt', a."submittedAt", 'createdAt', a."createdAt", 'role', am.role
      ) FROM public."ApplicationMember" am JOIN public."Application" a ON a.id = am."applicationId"
      WHERE am."personId" = person.id AND a."organizationId" = p_organization_id ORDER BY a.id, am.role
    ),
    'contracts', ARRAY(
      SELECT to_jsonb(c) - 'rentAddons' || jsonb_build_object('role', cp.role, 'signedAt', cp."signedAt")
      FROM public."ContractParty" cp JOIN public."Contract" c ON c.id = cp."contractId"
      WHERE cp."personId" = person.id AND c."organizationId" = p_organization_id ORDER BY c.id, cp.role
    ),
    'invoices', ARRAY(
      SELECT to_jsonb(i) - ARRAY['pdfUrl'] FROM public."Invoice" i
      WHERE i."personId" = person.id AND i."organizationId" = p_organization_id ORDER BY i.id
    ),
    'maintenanceRequests', ARRAY(
      SELECT to_jsonb(r) - ARRAY['personId'] || jsonb_build_object('messages', ARRAY(
        SELECT jsonb_build_object('body', reply.body, 'authorName', reply."authorName", 'createdAt', reply."createdAt")
        FROM public."MaintenanceComment" reply WHERE reply."requestId" = r.id AND NOT reply."isInternal"
        ORDER BY reply."createdAt", reply.id
      )) FROM public."MaintenanceRequest" r
      WHERE r."personId" = person.id AND r."organizationId" = p_organization_id ORDER BY r.id
    ),
    'favorites', ARRAY(
      SELECT to_jsonb(f) FROM public."Favorite" f
      WHERE f."personId" = person.id AND f."organizationId" = p_organization_id ORDER BY f.id
    ),
    'savedSearches', ARRAY(
      SELECT to_jsonb(s) FROM public."SavedSearch" s
      WHERE s."personId" = person.id AND s."organizationId" = p_organization_id ORDER BY s.id
    ),
    'messages', ARRAY(
      SELECT jsonb_build_object('id', m.id, 'subject', m.subject, 'body', m.body,
        'direction', CASE WHEN m."senderPersonId" = person.id THEN 'sent' ELSE 'received' END,
        'readAt', m."readAt", 'createdAt', m."createdAt") FROM public."Message" m
      WHERE (m."recipientPersonId" = person.id OR m."senderPersonId" = person.id)
        AND m."organizationId" = p_organization_id ORDER BY m.id
    ),
    'notifications', ARRAY(
      SELECT to_jsonb(n) - 'error' FROM public."Notification" n
      WHERE n."personId" = person.id AND n."organizationId" = p_organization_id ORDER BY n.id
    ),
    'documents', ARRAY(
      SELECT jsonb_build_object('id', d.id, 'title', d.title, 'type', d.type,
        'fileName', d."fileName", 'createdAt', d."createdAt", 'archivedAt', d."archivedAt")
      FROM public."Document" d
      WHERE d."organizationId" = p_organization_id
        AND (d."personId" = person.id OR
          (d."personId" IS NULL AND EXISTS (
            SELECT 1 FROM public."ContractParty" cp
            WHERE cp."personId" = person.id AND cp."contractId" = d."contractId"
          )))
      ORDER BY d.id
    )
  )
  FROM public."Person" person
  WHERE person.id = p_person_id AND person."organizationId" = p_organization_id;
$function$;

REVOKE ALL ON FUNCTION public.portal_person_export(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.portal_person_export(text,text) TO service_role;

COMMIT;
