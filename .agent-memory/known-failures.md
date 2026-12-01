# Known Failures

## FAILURE-0011: Host replay resumed with its hydration cursor inside the child

Status: SOURCE FIXED; LOCAL NEGATIVE/POSITIVE CONTROLS PASS; HOSTED GATES PENDING

Final PR69 main E2E46542674451 rejected React418/HTML during import resume.
Its candidate was not promoted. The bundled React19.2 canary lacks merged
React c18662405, so a lazy node resolving within a yield can replay its parent
host fiber without restoring the cursor. Exact old-bundle controls reproduce
the error; the merged correction preserves the existing DOM while still
detecting real mismatches. The unified version/hash guard, deterministic
webpack cache version and actual emitted-code check now cover both this fix
and the existing ping fix. See next-react-hydration-replay-20261201.md for
executed evidence, remaining Chromium/application gates and removal conditions.


## FAILURE-0010: Completed work and signing lost their durable UI receipts

Status: RESOLVED; VERIFIED LOCALLY ON XMM1wM9PbOHsIvK4TvGrh

The contractor action persisted a DONE work order and its report, but
WorkOrderActions rendered the completion receipt only when no transitions
remained. DONE still permits reopening to IN_PROGRESS, so that branch was
unreachable. The receipt now follows the canonical DONE state independently
of allowed next actions. Root's three focused rendering assertions pass in
`tests/work-order-completion-receipt.test.tsx`.

Similarly, the tenant signing form unmounts when the current party can no
longer sign. Its transient component receipt therefore cannot establish a
durable result. The contract page now shows the current party's canonical
`signedAt` and completed evidence after unmount/reload, while preserving the
distinction between that party's signature and all-party completion.
Resident's four focused rendering assertions pass in
`tests/ux-portal-rendering.test.ts`. Runtime job265 passed
`admin-contractor-report-review-retention-and-receipt` and
`portal-signing-local-otp-partial-complete-receipt` on build261 XMM1wM9PbOHsIvK4TvGrh:
the actual persisted report/receipt is visible, and both own-signature
receipts survive server revalidation and full reload. Staff per-party state
and the next permitted step also match the two real signatures. The full
release verdict remains separate from this local defect closure. Actual result and
loaded harness hashes: `../runtime/uiux-final-functional.json`, execution
`../runtime/uiux-execution-265-final-functional.json`.

## FAILURE-0009: Bundled React dropped a synchronous render-phase ping

Status: RESOLVED; VERIFIED LOCALLY ON XMM1wM9PbOHsIvK4TvGrh

The original UI/UX browser candidate received complete successful Flight
responses while same-route filter navigation stayed suspended. Next 15.5.29
bundles an older React renderer missing merged React commit c0d218f. A real
Flight chunk can resolve synchronously when subscribed during render; the
old suspended-with-delay branch neither restarts the stack nor records its
ping. The subsequent suspension removes the only retry.

The exact merged correction is backported to all ten affected normal and
experimental renderer bundles through a version/full-hash guarded,
idempotent postinstall. Builds refuse unpatched or unknown contents. The 47
focused integrity and actual Flight/renderer regressions pass, including
negative original-bundle controls and unchanged async/urgent behavior.
Candidate3 then exposed a second boundary: webpack reused a stale compiled
node_modules module despite the patched source hashes. A deterministic
manifest-based cache version now invalidates that prior cache, and a
postbuild gate executes the actual emitted App Router ping function for
sync/async/urgent behavior. Ten additional cache/artifact tests pass. The
guard rejects candidate3's real old emitted branch. On the clean new build
XMM1wM9PbOHsIvK4TvGrh the emitted-artifact guard passes, as do job265's
actual report period/filter/drilldown/CSV, soft navigation/history,
integration feedback and audit-filter scenarios, with zero JavaScript
errors. No unrelated state update is used to rescue a pending navigation.
See `next-react-ping-backport.md` for primary upstream references, complete
scope and removal conditions. Hosted release acceptance remains separate.

## FAILURE-0008: Generic action-form ref detached during native reset

Status: RESOLVED; VERIFIED LOCALLY ON XMM1wM9PbOHsIvK4TvGrh

Original UI/UX candidate job227 returned a real property-validation error,
but the generic ActionForm lost its entered name.
Its inline callback ref changed identity on each render. React detached the
native reset listener before the commit that called form.reset, then attached
it too late. The native listener itself remains necessary for the reasons in
FAILURE-0007; a synthetic onReset handler does not repair this boundary.

ActionForm now combines its DOM ref and preserveControlledForm with a stable
useCallback. It still deliberately remounts fields only after explicit server
success. Runtime job243 on build OLOaozlHZ5rflhF85bASX passed both
`admin-actionform-errors-pending-and-unsaved` and
`admin-file-input-retained-after-rejection`: text, checkbox and actual
selected file names survived their real server rejection. Both scenarios
passed again in job265 on XMM1wM9PbOHsIvK4TvGrh after the renderer/receipt
fixes. The actual result and loaded harness identity are recorded in
`../runtime/uiux-final-functional.json`. No draft or selected file is copied
into browser storage. Hosted release remains a separate gate.

## FAILURE-0007: Signing form reset and ambiguous expiry timezone

Status: RESOLVED; VERIFIED IN THE FINAL LOCAL PRODUCTION BUILD

O's real Chromium run reproduced two errors after requesting a signing code.
React 19's native action reset cleared the consent checkbox in the DOM after
an incorrect-code response even though controlled React state remained true.
The server also returned the canonical database expiry without a timezone;
a Europe/Stockholm browser interpreted this UTC timestamp as local time and
showed a newly issued, valid code as expired.

The first React `onReset` cancellation was insufficient in the actual new
build. Installed ReactDOM disables its delegated event system during the
commit that calls the native form reset; a native listener on the form is
required for that boundary. The existing challenge-ID effect must still
deliberately clear code and consent when a replacement challenge is issued.
The action serializes the authoritative expiry as an explicit ISO
instant at the client boundary; it does not add a new duration or move server
validation into the browser. Missing/invalid expiry remains absent.

Action/helper regressions cover naive UTC, PostgreSQL whitespace, explicit
offsets, invalid values and native-event cancellation/cleanup. Final browser
job 159 on build 157 passed without diagnostic DOM or response overrides:
database-matching positive Stockholm countdown, preserved code/consent after
wrong and expired codes, no premature signature, empty-field resend, renewed
consent and exactly one signature with canonical identity/version/hash/
challenge evidence. UI settlement, reload and version-file links passed with
zero browser JavaScript errors. See the O entry in
`ux-runtime-verification.md`; diagnostic job 151 is explicitly excluded from
acceptance. Hosted release status is recorded separately in PR #20.

## FAILURE-0006: Business conflict SQLSTATE caused RPC retry loops

Status: RESOLVED AND VERIFIED IN PRODUCTION THROUGH PR #20

Actual stale-editor browser testing found deliberately raised 40001 caused
PostgREST to retry instead of returning the conflict. The application remained
pending and the disposable database log filled the local disk. The forward
migration changes only the catalog-verified deterministic raises to PT409,
retaining guards, ACLs and genuine database serialization handling. See
`non-retryable-business-conflicts.md` and the final runtime/PR release record.

The forward migration is applied in production and its stored SQL, function
ACLs and absence of intentional 40001 raises were verified during the PR #20
rollout. The subsequent main `13de537f444eab535ebd0f5b5f1a472938014e7b` has
green CI and verified production aliases. Do not reapply this repair.

Local recovery retained database files and test evidence; only the temporary
process log was trimmed. Already executing retry loops require targeted
backend termination or a local service restart. Production preflight found
zero active API queries and zero API queries older than one minute; no
production backend was terminated.

## Historical failures

## FAILURE-0001: Generic adapter scaled and transacted incorrectly

Status: RESOLVED IN SOURCE

Resolution: migrated reads to scoped queries and multi-row writes to domain
RPCs; deleted the adapter and Prisma-shaped generated metadata. Lint and tests
prevent regression. Runtime query plans and command behavior remain part of
the database gate.

## FAILURE-0002: Local database verification unavailable

Status: BLOCKED

Evidence: Docker is absent in the current environment. No approved remote test
database credentials were supplied.

Resolution: run Supabase reset/push plus schema, RLS, Storage and concurrency
tests in an approved test environment.

## FAILURE-0003: Supabase CLI default config path is read-only here

Status: ENVIRONMENTAL

Evidence: the CLI attempted to create `/root/.supabase` and failed with EROFS.

Resolution: run in the normal developer/CI environment or set a writable CLI
config directory; do not weaken application filesystem permissions.

## FAILURE-0004: Internal npm mirror is missing locked Zod tarball

Status: ENVIRONMENTAL / OPEN

Evidence: on 2026-08-03 `npm ci` returned HTTP 404 for
`zod-3.25.76.tgz` from the configured internal package mirror.

Impact: post-change typecheck, Vitest and Next production build could not be
executed in this environment. Static project lint and Node syntax check passed.

Resolution: rerun the release gate in normal development/CI with a complete npm
registry. Do not change dependency versions solely to hide the mirror failure.

## FAILURE-0005: Current role/media/maintenance runtime gate unavailable

Status: ENVIRONMENTAL / OPEN

Evidence: the source archive has no Git metadata, no approved Supabase staging
credentials and no usable dependency installation in this runtime.

Impact: migration `20260804120000_role_context_consistency.sql`, real role
sessions, listing-media uploads, private maintenance attachments and Resend
receipt/internal/status e-mails are source/static verified only.

Resolution: apply the archive to the canonical clone, install locked
dependencies from a complete registry, push all migrations to staging and run
the acceptance matrix in `FADDEBO_KONSEKVENSRAPPORT.md`.
