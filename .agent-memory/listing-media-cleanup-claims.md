# Fenced listing-media cleanup and mixed-version rollout — 2026-11-28

## Problem and canonical change

The staged property-photo upload is registered in ListingMediaDeletion before bytes are uploaded, then adopted by edit_listing_record_versioned. A plain MVCC SELECT can still observe that queue row while an adopting transaction holds/deletes it, especially when stage expiry occurs before adoption commits. Deleting Storage bytes from that old snapshot can break the committed property photo.

Cleanup now obtains an atomic queue claim under `FOR UPDATE SKIP LOCKED`. The queue row carries a UUID claim token, claimedAt and a five-minute lease. The existing versioned edit locks the same queue row and rejects a missing/expired stage or any existing claim. Adoption keeps the original optimistic Property lock and deletes its staging intent in the same transaction.

The service-only `finish_listing_media_deletion(text,uuid,boolean)` command acknowledges only the current token. Verified Storage absence removes the queue row; a failed/unverified cleanup increments attempts and releases the lease. It never moves notBefore forward: a stage that has become eligible for cleanup must not become adoptable again after an uncertain Storage result. Expired worker leases may be reclaimed with a fresh token; a delayed old worker cannot acknowledge or release the new claim.

Existing explicit UnitMedia deletion remains immediate: the metadata-delete trigger creates an already-due cleanup row, and removeQueuedListingMedia claims that single key before removing bytes. A file is never removed without a successful claim. Storage failure and non-404 existence-check errors preserve retryable cleanup intent.

## Schema and rollout order

- `20261128190000_listing_editor_and_media_order.sql` introduces notBefore and property-photo adoption. At that introduction it revokes SELECT/UPDATE/DELETE on ListingMediaDeletion from service_role; INSERT remains for staging registration.
- `20261128210000_listing_media_cleanup_claims.sql` adds lease/fencing state, `claim_listing_media_deletions(integer,text)`, token-checked completion, and the versioned edit's explicit claim rejection. It repeats the queue revoke to cover local environments which had already applied the unreleased editor migration.
- The new migration was generated with `supabase migration new listing_media_cleanup_claims`. Its generated timestamp preceded prerequisite190000, so it was ordered after that prerequisite before use.
- Apply the complete ordered migration chain before deploying the new worker. No hosted migration, deployment or remote CI was performed by this work unit.

## Old-worker and application-rollback behavior

The production predecessor's worker reads the queue directly and does not understand stage expiry. Making queue reads/updates/deletes RPC-only prevents that worker from observing newly staged upload keys. A SELECT already completed before the introducing DDL can contain only pre-feature deletion keys, never later staging keys. After the revoke, an old worker fails closed on its raw read. Both queue triggers and the versioned editor are SECURITY DEFINER; new workers use only the two definer RPCs. Current upload registration is INSERT-only with no returned row/SELECT requirement.

An application rollback keeps staged photos safe because the raw-read grant stays revoked. A legacy cleanup cron can report a temporary permission failure until a compatible worker returns; durable queue entries remain. Older explicit UnitMedia deletion is still data-safe because its metadata was removed before the Storage delete. Do not restore raw queue SELECT as a rollback shortcut.

No new authenticated or anonymous function grant or table permission was introduced. Function grant registries include both new service-only signatures. verify_server_repository_reads now expects the queue's INSERT-only service surface and verifies that legacy raw reads are rejected.

## Verification and source freeze

- Focused media/worker/listing Vitest run: 4 files, 68/68 tests passed, including six claim/acknowledgement worker behaviors.
- Final runtime agent report: all six newly added SQL suites passed, including cleanup claims, versioned editing/order, server repository ACLs and related shared grant checks.
- Real PostgreSQL concurrency harness: **5/5 passed** after the final ACL delta. The scenarios prove legacy raw-read denial, adoption locking against an expired MVCC candidate then commit, adoption rollback followed by cleanup, claimed-stage rejection, and one-winner lease reclaim with stale acknowledgement fencing and failure retention.
- The SQL fixtures execute production commands as service_role; test-only temporary owner helpers inspect state and simulate lease expiry without loosening production table ACLs. These helper definitions/grants are rolled back.
- Parent aggregate verification reported **516 unit tests passing**, clean typecheck and lint/function-grant checks. The parent owns the final production build/browser report and any later integration correction.
- Source freeze was confirmed to the parent after these results. No additional source/schema/test changes are planned by this work unit.

The remaining shared acceptance at this checkpoint is the runtime agent's isolated local Kong CORS repair and final browser upload checks. No hosted operation, commit, push, deployment or remote CI was performed by this agent. A previous SQL-test false failure mixed a volatile finish mutation and an EXISTS assertion in one expression; assertions now inspect in a separate statement after the mutation.

## Verified follow-up: conflict response code

The final browser check found an inherited PostgREST retry loop for deliberately raised SQLSTATE 40001. The forward migration `20261128220000_non_retryable_business_conflicts.sql` now changes the versioned photo editor and media-order conflict responses to PT409 together with the exact existing canonical business-conflict inventory. It preserves signatures, ACLs and locking behavior. The four affected SQL suites and the actual photo concurrency harness (5/5) passed again after this migration. See `non-retryable-business-conflicts.md` for the exact inventory, primary source and direct REST evidence. The parent-directed clean full replay is waiting for the final maintenance read-state/service-deadline migration.

## Verified Storage compatibility follow-up

The real local Storage backend returned generic HTTP 400/Bad Request from HEAD exists() after successful deletion, while metadata info() returned HTTP 400 with explicit Storage statusCode 404/Object not found and null data. The worker now resolves only ambiguous HEAD 400 through metadata info(), without downloading file bytes. It completes the claim only after no-error absence or explicit 404/NoSuchKey evidence. Generic 400, 403, 500, a still-existing metadata row and metadata transport failure retain the durable intent; the same claim token remains required for acknowledgement.

The focused worker/webhook run passed **19/19 tests**, including 13 media-cleanup cases. The real info() response exactly matched the new positive regression. Parent/runtime owns the final production-mode worker/browser invocation. No claim/adoption SQL or role grants changed for this compatibility correction.

Final isolated verification subsequently passed **118/118 canonical migrations and 38/38 SQL suites** after real Auth/Storage bootstrap. See maintenance-staff-state-sql-verification.md for reproducible evidence and the clean-database boundary.
