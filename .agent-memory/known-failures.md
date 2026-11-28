# Known Failures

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
