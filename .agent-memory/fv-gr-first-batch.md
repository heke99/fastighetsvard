# FV-GR first implementation batch

Source and remaining register: https://github.com/heke99/fastighetsvard/issues/89

- FV-GR-004 uses the saved listing timestamp for every status action from the editor. The authenticated wrapper verifies property scope and locks the listing before comparing the version and calling the existing status command. The existing command is retained for deployment compatibility. The operational property scope SQL suite exercises stale and current versions.
- FV-GR-002 checks the Storage SDK's returned removal error after finalization. Previously committed media still receives its receipt.
- FV-GR-047 sends temporary signed URL issuance errors through the route's existing 503 path. Explicit missing-object errors keep the 404 path.
- Resume with FV-GR-003 and FV-GR-001. Verify the new migration and SQL suite in disposable PostgreSQL before release. Deploy the migration before rolling out the code that calls the new RPC.
