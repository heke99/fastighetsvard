# FV-GR first implementation batch

Source and remaining register: https://github.com/heke99/fastighetsvard/issues/89

- FV-GR-004 uses the saved listing timestamp for every status action from the editor. The authenticated wrapper verifies property scope and locks the listing before comparing the version and calling the existing status command. The existing command is retained for deployment compatibility. The operational property scope SQL suite exercises stale and current versions.
- FV-GR-002 checks the Storage SDK's returned removal error after finalization. Previously committed media still receives its receipt.
- FV-GR-047 sends temporary signed URL issuance errors through the route's existing 503 path. Explicit missing-object errors keep the 404 path.
- Resume with FV-GR-003 and FV-GR-001. Verify the new migration and SQL suite in disposable PostgreSQL before release. Deploy the migration before rolling out the code that calls the new RPC.

## PR #90 verification follow-up

- Updated both SQL grant inventories after the first CI run rejected the new authenticated RPC. The property-scope suite now executes the commands under the actual PostgreSQL authenticated role and checks a stale saved version after an edit, the current version, and denial for the unassigned property even when its version is correct.
- Added a Storage SDK returned-error replay test for FV-GR-002 and separate explicit-missing and temporary-error tests for FV-GR-047. Replaying a successful upload retries cleanup without a second write. Scheduled cleanup of abandoned staging objects remains FV-GR-001.
- The migration is additive. The predecessor still calls the original signature. Roll forward with the migration first, then the app. Keep the legacy command for the compatible rollback window.

## FV-GR-003 publication readiness

The catalog and publication command use the same internal database read model for brand, category, amount, dates, unit status, reservations and binding contracts. Publication locks the listing and unit before applying the rule. The staff preflight exposes only the scoped listing result and reports future visibility separately from blockers. The rollout adds an RPC and preserves the existing catalog projection and legacy status command signature. Apply the migration before deploying the new staff page.

Resume FV-GR-001 at `prepareListingMediaUploads` and the scheduled worker in `src/app/api/internal/webhooks/process/route.ts`. Preparation currently deletes by Storage creation time, even though a resumed ticket can extend access to the same object. Replace that scan with a bounded scheduled claim that serializes against renewal and finalization.
