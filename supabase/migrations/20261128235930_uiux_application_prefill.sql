BEGIN;
CREATE FUNCTION public.current_person_application_prefill()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object('submittedAt', a."submittedAt", 'answers', jsonb_build_object(
    'currentHousing', s.snapshot #>> '{submittedPayload,currentHousing}',
    'currentLandlord', s.snapshot #>> '{submittedPayload,currentLandlord}',
    'employment', s.snapshot #>> '{submittedPayload,employment}',
    'employer', s.snapshot #>> '{submittedPayload,employer}',
    'employmentType', s.snapshot #>> '{submittedPayload,employmentType}',
    'monthlyIncome', s.snapshot #>> '{submittedPayload,monthlyIncome}',
    'otherIncome', s.snapshot #>> '{submittedPayload,otherIncome}',
    'pets', s.snapshot #>> '{submittedPayload,pets}',
    'vehicles', s.snapshot #>> '{submittedPayload,vehicles}'
  ))
  FROM public."Application" a
  JOIN public."ApplicationMember" mine ON mine."applicationId" = a.id
    AND mine."personId" = public.current_app_person_id() AND mine.role = 'MAIN_APPLICANT'
  JOIN public."ApplicationSnapshot" s ON s."applicationId" = a.id
  WHERE a."organizationId" = public.current_app_organization_id() AND a."submittedAt" IS NOT NULL
  ORDER BY a."submittedAt" DESC, a.id LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.current_person_application_prefill() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_application_prefill() TO authenticated;
COMMIT;
