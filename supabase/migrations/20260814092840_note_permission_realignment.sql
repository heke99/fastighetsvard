-- Production's recorded version of the note ACL realignment.
-- Production already had the note enum when this was applied. On clean
-- replay the next notes migration creates both the enum and its grants.
BEGIN;

DO $legacy_note_grant$
BEGIN
  IF to_regtype('public."NoteEntityType"') IS NULL THEN
    RETURN;
  END IF;

  IF to_regprocedure('public.note_entity_permission(public."NoteEntityType",text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.note_entity_permission(public."NoteEntityType", text) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.note_entity_permission(public."NoteEntityType", text) TO authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.note_entity_permission(public."NoteEntityType", text) TO service_role';
  END IF;
END
$legacy_note_grant$;

COMMIT;
