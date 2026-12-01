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

The migration adds only the table and service-only RPCs. Existing app instances still use the old opportunistic Storage scan. Retire those instances before relying on the new worker's protection; application rollback must use a release without the old scan. Staging objects issued before cutover are registered if renewed or finalized. Migration 20261201205500 supplies the bounded legacy adoption. Record the drain explicitly through the service-only retirement RPC. The worker then waits three hours from the database timestamp and advances a durable keyset cursor. Active leases are preserved and recreated tombstoned objects retain the renewal fence. The local service-role SQL test passed. Actual retirement authorization and execution remain release operations.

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

## FV-GR-011 and FV-GR-012 rental round at activation

The reservation records the winning listing and currently published parallel listings for the same unit and planned start. A future publication or later planned move-in excludes a parallel listing. Activation closes the matching publication generations and history, and closes other non-final applications received by reservation time with a reason and an in-app final notice. Reservation itself leaves applications open. A republished generation and later applications are preserved. For existing reservations without a snapshot, use the linked winning listing only. There is no reliable historical association for parallel listings of those older reservations.

The browser journey covers draft and ten real Storage uploads, contested publication, reviewed offer, acceptance, signing, activation and the move-in form. The added round regression checks a parallel listing and application, a separately scheduled later listing, history and the final notice.

## FV-GR-013 withdrawn offers

The database records a withdrawal reason and writes the applicant's in-app notice in the same transaction as the state change. The reason distinguishes another accepted offer, completed letting and closed signing. The applicant's own application shows the reason for the latest withdrawn offer. This message does not close the application, which has a separate final notice at activation. Existing withdrawn offers keep their original history.

## Executed local evidence

The authenticated publication RPC waited on a separate editing transaction,
then rejected its stale version with PT409. A new review passed. A stage
renewal held in a separate transaction fenced the worker against the expired
candidate. The cron removed an expired real Storage file and preserved its
renewed and active neighbors. The production-mode browser journey passed
draft, ten files, contested publication, offer, reservation, signing,
activation, matching-round closure and move-in. The document route returned
303 with matching hash, 404 after explicit absence, and 503 after 5.1 seconds
while only the local Storage container was stopped.

FV-GR-055: the new withdrawal UI initially added a second portal read and
broke the application-participant component regression. The reason is now
part of the existing scoped detail response. This also removes the extra
request from every main applicant's detail page.

## FV-GR-009 resumable signing code email

The pending challenge records a durable per-request UUID. The browser keeps
only this retry UUID until it sees the server receipt. The service derives
the same OTP from a server secret and the operation, contract, version and
recipient binding, so no plaintext OTP is stored. The provider request uses
the challenge ID as its idempotency key and a confirmed replay skips the
provider. The existing confirmation command retires the previous verified
delivery only after the new provider call succeeds. An expired or superseded
request instructs the browser to start a new operation. Apply the migration
before releasing the browser code. External delivery remains deferred.

FV-GR-056: during verification, the initial receipt had more timestamp
precision than the stored expiry, changing the result after a lost response.
The challenge now saves and returns the same database precision and
preserves the original resend cooldown. The signing source SQL suite checks
identical pending receipts, confirmed replay, digest and recipient binding,
and one rate-limit charge per operation.

## FV-GR-015 and FV-GR-016 move-in worklist and tenant plan

The 30-day and overdue queues read open MoveInCase records joined to active
contracts, using the Stockholm calendar and stable start-date ordering.
Completed cases and signed contracts awaiting activation are separate
filters. The dashboard uses the same population as the 30-day link.
Staff confirm the time, meeting place and next step on the same case under
a version lock. The resident contract read returns the three fields only to
a tenant or co-tenant of that active contract. The browser journey confirms
the plan in admin and reads it back signed in as the other actor.

## FV-GR-017 old listings after move-out

The canonical move-out transaction pauses existing stale public listings,
ends their open publications and records audit and outbox intent. The
workflow keeps later planned dates and a later contract's reservations and
captured listings. Republish through the normal reviewed publication action.

## FV-GR-006 integration visibility

The authenticated integration route `GET /api/v1/listings/visibility?id=…`
checks up to 100 tracked IDs against the same current catalog in one
database read. It reports a database check time and treats unknown and
out-of-organization IDs identically. Applications passing their deadline
and direct staff changes affect the next read. Existing listing fields and
publication webhook consumers retain their contracts.

## FV-GR-028 and FV-GR-039 presentation

Portal invoice detail keeps the historical payment fields but only enables
the three copy actions when the invoice status allows payment, its balance
is positive and it is not a credit invoice. Tenant registration and the
invitation service no longer return or display the activation URL.
The registration receipt distinguishes handoff to email from an
unconfirmed send without echoing provider messages.

FV-GR-057: the browser signing tools looked for a retired sentence in the
local disabled-email plaintext. That prevented the tests from verifying
the authenticated OTP flow after the email template had changed. The
tools now parse the current "Din engångskod" line and keep the code out
of their outputs.

## FV-GR-030 payment correction time

The external payment command records the application time on its allocation
only when a corrected payment is actually applied. The resident invoice
reads the timestamp via its existing owned allocations and shows it beside
the original payment date, even if the invoice status did not change.
Legacy allocations keep a null correction timestamp.

## FV-GR-031–033 reports

The property detail reuses the authorized contractual occupancy read and
links to the report with that property's filter. The operational status
figures remain separate. Unit export enrichment reads only the report's
selected IDs and retains SQL's protected-identity mask. Filtered invoices
include their own accounting period and the report's balance reference
timestamp. The financial overview includes that timestamp for overdue
balance and continues to report current, rather than historical, balance.

## FV-GR-043–045 saved searches and favorites

The saved-search page explains current results and lack of automatic mail
or SMS for all states, including an empty list. A favorite retains up to 120
characters of its public title. Existing favorites are backfilled only
where the listing is still public. Earlier hidden favorites can remain
unlabeled. The portal uses the shared 50-row pagination with deterministic
creation-time and ID order. It reads catalog visibility only for that page.

## FV-GR-025 report replacement

Both first-party work order views prefill the previously saved report and preview optional fields after trimming. Confirming the report submits a new overload of the canonical work order command. It authorizes and transitions through the existing command and clears explicit empty fields in the same transaction. The old overload preserves patch behavior for existing clients. The work order lifecycle SQL test covers legacy preservation and confirmed replacement under the service role. Browser verification of a reopened order remains pending.

FV-GR-058 arose when the saved-search wording change made the existing rendering test fail. The exact expectation now checks the new status message in the normal saved-search list.

## FV-GR-020 guest maintenance

The public form retains only its server-generated operation ID and a brand-bound expiring HMAC in session storage. Recovery queries the persisted receipt and returns its request number after validating the proof. A user can explicitly start a new report. `verifyGuestMaintenanceReceipt` on local Chromium and Supabase proved commit followed by a lost network response, reload, the same request reference, exactly one intake, minimal client metadata, and rejection of a forged proof.

## FV-GR-048 document links

The incident runbook documents which routes use per-request authorization and which issue short-lived Storage redirects. Local Storage confirmed a 60-second token returned the original bytes and rejected the same URL after the expiration timestamp with InvalidJWT. Document-level decisions requiring immediate revocation would require delivery through an app authorization check on each request.

## FV-GR-036 import termination

Active import jobs now retain whether their source was removed after the retention deadline or by an operator's cancellation, with expiry taking precedence after the deadline. The log shows created and unprocessed counts, and old jobs without a persisted reason retain an explicit unknown reason. Local SQL acceptance proved durable cancellation and automatic expiry, removal of source data, and existing 500-row retry behavior. The regular Chromium scenario checks cancellation and the new summary.

## FV-GR-052 release evidence

Read-only production Supabase transaction confirmed 142 migrations and latest `20261201093427`. The set exactly matches main `b0efead`. The 17 additional PR migration versions `20261201200000` through `20261201201600` are absent from production, as expected before deployment. A separate build of `b0efead` passed a local Chromium smoke on the migrated schema for public routes and a committed guest maintenance intake. The release gates still require exact candidate CI, post-migration readback and any additional rollback flows required for the release.

FV-GR-059 arose when the guest receipt recovery added two cases that disable form editing and the old source test asserted the literal pending-only expression. The test now checks the complete condition. The real interrupted-response browser scenario also proves the behavior after a successful commit.

## FV-GR-049 operational queue health

The authorized cron response and structured completion event now include six independent queue snapshots with pending, retrying, terminal failure, and oldest pending fields. HTTP handling remains independent of the snapshot and a failed read is recorded as unavailable rather than zero counts. The SQL test used the real service role and checked retry, terminal failure, exclusion of delivered jobs, oldest timestamp, and the browser-role ACL. The worker tests check snapshot reporting through the authorized handler. Deployment alert configuration has not been modified.

## FV-GR-040 message reach

Staff history distinguishes copies stored, currently reachable verified accounts, and read copies. Important notifications report the number of unread recipients who cannot currently access their copy, without exposing any names. The authenticated SQL communication suite verified counts for both optional and important notices and preserved the existing organization and resident isolation. Full staff browser verification remains pending.

## FV-GR-042 message audience paging

Preview requests transport at most 50 names and use a stable name/person order. Page navigation checks that the current full audience still matches the reviewed snapshot. The actual send continues to validate every recipient inside its transaction. Under authenticated roles the SQL suite verified 50 and 4 recipients on separate pages, stable snapshots, rejection after an off-page change, and 53 copies after a fresh preview.

## FV-GR-041 building audiences

Staff can select a building within a property. Preview and send share the same database rule and the snapshot identifies the building as well as the full recipient set. Building details are retained in the batch history, and resident messages retain their existing parent-property link. Under authenticated roles the SQL suite proved the scoped audience, denial of a building from another property, stale target rejection, durable replay, and historic building name. Browser verification remains pending.

## FV-GR-026 invoice reconciliation

A database trigger requires a supplier invoice reference on new invoiced work orders. The authenticated staff command saves the reference, status, and audit in one transaction, returning the saved result for a retry with the same reference. A worklist filter and the ordinary detail action allow reconciliation of legacy orders without a reference. Local SQL proved denial for a reader and for the old reference-free RPC, allowed transition as a staff writer, verified one audit event on replay, and completed the older record. The schema-first window intentionally prevents an older app from marking an order invoiced without evidence. Other older transitions remain available. A rollback to the former application leaves this one action paused until the compatible application returns.

## FV-GR-060 explicit report clearing

The first local Chromium pass retained a prefilled cost after an attempt to clear the text control. Each optional field now has an explicit clearing action that updates review state and invalidates earlier confirmation. The repeat administrator Chromium run showed both cleared preview fields and persisted nulls. The same run verified work order invoicing, building selection with invalidated preview, correctly scoped delivery, and the important-message follow-up status. The contractor browser suite includes the reopening and clearing sequence.

## FV-GR-007 viewing schedule changes

The staff viewing detail can reschedule or cancel the whole scheduled viewing. The owner command checks the listing's property scope and an expected schedule revision, locks in the same order as booking, and uses a stored receipt for retries. Rescheduling retains bookings and waiting-list positions. Cancellation ends them and hides the slot from booking and the public listing. Transactional notifications and existing portal email intents are generated from the same change. Actual property-level authenticated SQL checked out-of-scope denial, current and stale revisions, exact replay, full cancellation, catalogue removal and no rebooking. Ordinary browser acceptance is pending.
