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

## FV-GR-001 scheduled listing staging cleanup

Ticket issuance and renewal register the Storage object key before issuing a two-hour upload token. Finalization extends the protection before reading a staged file, with existing committed media still eligible for receipt replay. The cron worker claims at most 25 expired keys per invocation. A failed or interrupted Storage removal is retried after the five-minute worker lease. The acknowledged row remains as a tombstone so a delayed worker can never delete a newly renewed file at the same key.

The migration adds only the table and service-only RPCs. Existing app instances still use the old opportunistic Storage scan. Retire those instances before relying on the new worker's protection; application rollback must use a release without the old scan. Staging objects issued before cutover are registered if renewed or finalized. Any remaining legacy objects need a bounded backfill after the old instances have been retired for at least three hours. Do not infer expiry of an untracked signed upload from the creation timestamp while old instances can still issue tokens.

## FV-GR-005 and FV-GR-053 media removal receipts

The confirmation still belongs to the admin action. The PostgreSQL command derives the actor and property permission, then writes the media deletion, existing Storage cleanup trigger, audit, and stable operation receipt together. A repeated request receives the same result after a new property permission check. The scheduled worker processes the committed cleanup key.

FV-GR-053: a renewed upload could recreate a deliberately removed photo after its permanent Storage cleanup finished. The canonical recovery and append commands now reject a media identity with a committed removal receipt while holding the existing unit lock. A new selection uses a new identity. The authenticated SQL suite checks one audit, receipt replay, cleanup intent, property denial, and stale upload rejection.

## FV-GR-008 reviewed offer terms

Application detail shows the actual rent and access date calculated by PostgreSQL. The staff form sends those values and the reviewed application version together. The scoped send command takes the canonical unit, application and listing locks, checks all three reviewed values, then calls the existing offer command. Its legacy signature still serves an older app during database-first rollout. The SQL test changes the rent and access date after review, expects PT409, then sends a freshly reviewed quote and verifies the stored terms.

## FV-GR-010 unsigned reservations

The existing cron invokes the canonical expiry command in bounded batches under the same advisory and unit locks as offer handling. Only fully unsigned contracts with expired reservations and signing sessions are eligible. The transaction releases the unit if no binding contract or newer reservation still needs it. The cron reports partially signed cases separately for the existing manual signing workflow. The lifecycle SQL suite checks the real service_role path, the manual count, release and preservation of a replacement reservation.

## FV-GR-014 early move-in

The canonical move-in command checks the Stockholm calendar date under the contract lock. Before the contractual date the action requires an authenticated staff decision with a reason. The case and audit persist the reason, deciding actor, timestamp and original contractual date in the same transaction. The admin form exposes the field for future start dates. The lifecycle regression verifies rejection without a decision, the authenticated exception and replay without rewriting the decision.

## FV-GR-054 document Storage outage timeout

An authenticated document read returned matching bytes via the signed URL and 404 when Storage confirmed absence. Stopping only local Storage made the same route exceed a 25-second caller limit without returning 503. The document-link signing call now has a five-second upstream timeout and reports a transport error separately from confirmed absence. Other admin-client callers keep their existing transport behavior.
