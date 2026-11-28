# UX completion: people, applications and resident portal

2026-11-28. Work continues on `ux/portal-foundation-stage-a`; this record describes the source changes in this batch, not closure of the unavailable original UX-001–280 master register. No push, CI trigger or production mutation was performed by this work unit.

## Implemented behavior

- Person history links open the exact contract/invoice using the authorized person filter and exact record filter. Applications now accept a person filter guarded by `canFilterAdminPerson`, retaining it across status filtering, pagination and detail/back navigation. Existing protected-identity and related-resource permissions remain authoritative.
- The application list accepts the dashboard's `active` alias and keeps it across pagination/detail/back. Person filters accept bounded canonical text IDs (including UUIDs with fixture suffixes), with the same exact authorized lookup; IDs are not incorrectly restricted to bare UUIDs.
- Application status changes use `ActionForm` feedback/pending protection around the existing canonical action, retaining `expectedStatus`. Terminal assessments and sending offers require an explicit confirmation. Canonical permission/conflict errors are returned to the form. Applicant offers have a deliberate confirm/cancel step; supplement and withdrawal forms show success feedback.
- Signing uses controlled OTP/consent fields, preserves them across validation failures and resets them for a new challenge. The expiry comes from the server and the countdown is advisory. Resending bypasses native validation of the old code; actual verification still uses the canonical signing service. Changed document versions prompt a reload. Successful signing refreshes contract/home overviews.
- Notice dates are strict calendar dates, so `2027-02-30` cannot silently become a March notice. Reasons are bounded to 2,000 characters. The existing idempotency/person binding and pending-review semantics remain intact.
- Document catalog searches title/contract number and filters by type before paging. The new canonical `current_person_document_catalog_page(text,integer,integer,text,text)` returns a bounded page plus exact total, including history beyond 200. The former one-argument function delegates to that same predicate and preserves file authorization metadata behavior. Archived and unrelated documents remain excluded. Document routes stay private, with open/download controls only when a file exists.
- Inbox has separate message/notification views, an unread filter, stable paging and focused item pages. Listing and prefetching never mark items read. Opening an item marks only that item through the existing RLS-scoped update helper and offers retry feedback on failure. Reads have explicit organization/person predicates; protected sender names are redacted.
- Invoice payment amount copying is available only for payable statuses and positive finite balances; amounts use Swedish decimal format without grouping. Invoice lines use the shared mobile table treatment and missing PDFs have an explicit explanation. These extend the previously recorded UX-163/164/177/178/186 areas without claiming new ID closures.

## Follow-up F: resident report recovery

- The reply textarea is controlled, disabled while submitting, retained after a rejected result or transport failure, and cleared only after success. Failed replies retain the canonical operation ID, so retries still use `add_shared_maintenance_reply_once`.
- A partial new-report receipt retains failed `File` objects and their original upload slots, and offers immediate completion against the already created request. The existing-request detail also supports adding/reselecting attachments. Recovery never invokes create again after a saved receipt.
- Existing-case upload preparation and finalization both derive organization/person from the session and authorize the exact owned request. Signed upload claims bind the request, operation, slot and SHA-256. The same canonical finalizer verifies the actual bytes. Original unbound create claims are not accepted by the existing-case action.
- The five canonical `${requestId}-attachment-${slot}` document IDs remain the durable slot boundary. Same-content retry is idempotent, including a lost response and reselecting after reload. A different concurrent winner is reported as failure, its document remains intact, and only the losing file is removed; a retry can select another available slot. Only confirmed slots are removed from the client selection.
- The new-report form freezes during submission. Users without a current rental see contact/history/contract links plus the existing canonical `EmergencyContact`, rather than an impossible submission form. Detail titles, body text, filenames, comments and status history wrap on narrow screens.
- No new F schema or policy path was introduced. Runtime identified the pre-existing authenticated `Document` → `ApplicationMember` → `Application` RLS recursion and owns the narrow policy/helper migration and real-role regression.

## Independent D review

Reviewed root's listing editor, upload, media manager, edit/media actions and versioned editor/reorder SQL. Reported publication-time editing/consent race, internal navigation data loss, caption reset on errors and property-photo orphan on a failed versioned save. A final review found cancellation during save-and-leave, create retry duplication, media retry/partial-manifest loss, and the photo-expiry cleanup race. Root owns the editor/navigation fix and the maintenance work unit owns the cleanup claim; this work unit was then explicitly assigned D2/D3 below.

## Follow-up D2/D3: draft and media recovery

- New `create_admin_listing_once(text,text,text,text,text,jsonb)` delegates to the existing `claim_idempotent_operation`, `create_audited_admin_catalog_record` and `complete_idempotent_operation` within one transaction. It is service-only and validates the current active organization actor. The request hash uses the unit and raw intention fields; derived slug candidates and current unit defaults cannot break replay. A changed intention still rejects with the existing idempotency conflict.
- `createListingRecord` passes a stable operation through slug collision retries. The listing creation action distinguishes validation failures from an uncertain create response, and always retains a confirmed draft receipt if media subsequently fails.
- `ListingUploadForm` retains the operation in memory/session storage and freezes the original form snapshot after an uncertain response. A partial saved draft uses the same canonical replay and only finalizes remaining media. Confirmed uploaded IDs remove only those File objects; same filenames across image/floorplan types are unambiguous.
- Signed upload renewal checks the existing signature, actor, organization, unit, listing and immutable file metadata, then keeps the same media ID while renewing the upload URL/ticket. Unknown transport outcomes retain IDs. Confirmed failed IDs set `staged:false`, so a missing blob is uploaded again to that same ID. A current committed UnitMedia row is acknowledged without a second append/upload.
- Each media item finalizes independently; a transport failure preserves that item without losing successful acknowledgements for other files. Cleanup failures after a confirmed append do not turn success into an unknown outcome.
- An uncertain attempt has a scoped link to the unit's listings. Explicitly confirming that these were reviewed enables “Avsluta försöket och börja om”; only then is the unit's operation replaced and editing restored. File objects and their media identities remain available. No automatic new create occurs after an ambiguous response or changed hash.
- CLI generated `20261128183117_listing_creation_recovery.sql`; the process returned a PostHog shutdown timeout after confirming file creation. No production apply was performed. The SQL regression uses only fixture writes before entering the service role where those writes are intentionally restricted.

## Database rollout

Apply `supabase/migrations/20261128195000_portal_document_catalog_paging.sql` before running the new document page. The new function grants EXECUTE to authenticated, not PUBLIC/anon, and derives actor identity from the existing session helpers. No caller-supplied person or organization is accepted. Root owns shared grant allowlists; the new signature has been registered there.

Apply `supabase/migrations/20261128183117_listing_creation_recovery.sql` before the revised creation action. Root registered its exact service-only signature in shared grant checks. Runtime reported local application/grant success and root reported the two-transaction listing create/replay/hash-conflict case passed. `supabase/tests/verify_listing_creation_recovery.sql` covers stable receipts after changed defaults/candidate slug, one listing/audit, hash conflict, unique slug retry rollback and org/inactive actor denial. Its initial fixture tried a deliberately forbidden service-role User UPDATE; this was corrected to a pre-created inactive actor before source freeze.

## Executed verification

- `npx vitest run tests/ux-portal-completion.test.ts tests/ux-person-workflow.test.ts tests/ux-portal-stage-a.test.ts tests/portal-document-files.test.ts`: 44/44 pass.
- `npx vitest run tests/ux-portal-rendering.test.ts`: 7/7 pass.
- `npx vitest run tests/ux-listing-actions.test.ts`: 40/40 pass.
- `npx vitest run tests/ux-portal-rendering.test.ts tests/ux-person-workflow.test.ts`: 18/18 pass after adding the active-filter regression.
- `npx vitest run tests/ux-maintenance-portal-recovery.test.ts tests/maintenance-receipt.test.ts tests/maintenance-staging-cleanup.test.ts tests/ux-portal-rendering.test.ts`: 37/37 pass (22 recovery, 4 receipt, 2 staging, 9 rendering).
- `npx vitest run tests/ux-portal-rendering.test.ts tests/ux-listing-actions.test.ts tests/ux-maintenance-portal-recovery.test.ts tests/maintenance-receipt.test.ts tests/maintenance-staging-cleanup.test.ts`: 78/78 pass, including the later canonical text-ID/denial rendering regressions.
- `npx vitest run tests/ux-listing-creation-recovery.test.ts tests/listing-media-finalization.test.ts tests/listing-media-staging.test.ts tests/ux-listing-actions.test.ts`: 64/64 pass (11 creation, 7 finalization, 6 staging/renewal, 40 editor/reorder boundaries) after the explicit reset/restage fixes. Expected simulated transport failures logged during negative tests; no test failed.
- `node scripts/lint.mjs`: pass at 113 canonical migrations.
- `git diff --check`: pass.
- Final targeted `npm run typecheck`: pass after D2/D3 reset and restage fixes. Previous transient errors in the other work unit's user-label query were corrected by that owner. Root owns the final full-tree verification against the frozen sources.

`supabase/tests/verify_portal_document_paging.sql` covers >200 history, stable order, filters before paging, literal wildcard search, empty-page totals, archived/other-person exclusion and compatibility file authorization. Runtime agent has been asked to apply/run this locally. SQL and authenticated browser results must be recorded by the runtime agent/root before marking acceptance complete.

Runtime reported document paging/download, read isolation, complete OTP signing plus countersigning, notice confirmation, application supplement and offer acceptance working. Uploads were initially blocked by local CSP and root corrected that configuration. Exact-source build, signed storage upload, partial finalization retry and lost-response browser acceptance remain runtime/root-owned gates at this source freeze; no optional implementation work is planned.

## Acceptance targets

- Documents: fifth page; title/type filters; missing-file state; exact-ID file authorization; no another-person document access.
- Inbox: list remains unread; focused open marks only one item; unread filter refresh; notifications; read failure retry; another-person item returns not found.
- Applications: pending/error/success; confirmation; stale expected status; scoped-person navigation; offer accept/decline confirmation and resulting canonical status.
- Signing: new code, invalid/expired OTP, resend with empty old-code field, consent, changed version, successful signature, strict notice dates and duplicate/idempotent notice.
- Mobile: message/detail/document cards and invoice rows, keyboard controls and meaningful labels.
