# Next Actions

## Current task — finish original UI/UX findings

Read `uiux-final-completion.md` and `uiux-completion-matrix.json`. The original280 short titles have now been recovered; the previous unavailability statement below is historical. User authorized completion and production, with Resend DNS/external mail deferred.

## Active continuation — etapp O, 2026-11-28

Read [the canonical release journal in PR #20](https://github.com/heke99/fastighetsvard/pull/20)
first. The original UX consolidation and PR #24 scanner repair are already
merged and production-verified. Do not reapply their migrations or reopen
that completed release sequence.

The current O scope and its explicit provenance are in
`ux-stage-o-2026-11-28.md`; executed browser/database results are in
`ux-runtime-verification.md`. The O branch includes concurrent main PR #25.
If its release journal already records green final PR/main CI, the correct
READY deployment, production aliases/smoke and ordinary cron completion,
the operational O delivery is complete. Do not create another commit/CI
cycle solely to copy the resulting commit SHA into its own source files.

At a source-only checkpoint, finish only genuinely remaining affected local
checks, publish the consolidated O change, verify all four PR CI jobs,
merge with the expected head, verify main CI, promote the exact READY
deployment and confirm its aliases/live behavior. Observe the next ordinary
worker tick; do not manually execute the production queue for acceptance.
Close PR #2 as superseded only after its remaining intended behavior is
included in the delivered version. No new database migration or reseed is
needed for O.

Resend DNS and external email delivery are deferred by the user. Do not
request the same authorization again or treat this explicit deferral as an
instruction to hold the rest of the production release. The original
UX-001–280 list remains unavailable; the new operational O definition is
documented, not reconstructed. Keep the separate FAD register independent.
The original archive/dependency/local-runtime blockers below are historical.

## Historical tasks

## TASK-0001

Priority: P0  
Status: COMPLETE (source/static)  
Goal: separate FaddeBo brand from the legal organization.  
Completed: model, forward migration, RLS/grants, seed/bootstrap, copy,
configuration and automated assertions.  
Next exact step: execute migration `20260725010000_faddebo_brand.sql` as part
of the full chain in a real Supabase test database.

## TASK-0002

Priority: P0  
Status: COMPLETE (source/static)  
Goal: replace multi-row fake transactions with locking RPC commands.  
Completed: application, listing, contract, maintenance, portal, staff,
payment, tenant, customer, supplier, invitation, webhook and invoice commands.  
Next exact step: run rollback/idempotency and real parallel PostgreSQL tests.

## TASK-0003

Priority: P0  
Status: COMPLETE (source/static)  
Goal: remove the full-table legacy query adapter.  
Completed: all public, portal, auth, admin, API and integration callers now use
scoped repositories; adapter, generated schema and counter shim were deleted.  
Acceptance evidence: no source `@/lib/db`, `db.$transaction` or `select("*")`;
lint/typecheck/40 tests/build pass.

## TASK-0004

Priority: P0  
Status: BLOCKED — DATABASE REQUIRED  
Goal: prove the current 36-migration chain and authorization boundaries at runtime.  
Exact commands: `supabase start`, `npm run db:reset`, `npm run db:verify`,
`npm run test:rls`, then real parallel transaction tests.  
Acceptance: clean install and upgrade, function signatures, negative
cross-organization access, private Storage paths and concurrency invariants
all pass.

## TASK-0005

Priority: P0  
Status: BLOCKED BY TASK-0004  
Goal: run browser and provider release gates.  
Scope: registration, application, offer/reservation, signing/activation,
portal, notice/move-out, inbound/outbound webhook, outbox worker, accounting
provider and deployment smoke tests.

## TASK-0006

Priority: P0  
Status: COMPLETE IN SOURCE; RUNTIME VERIFICATION PENDING  
Goal: establish owner, fastighetsvärd, applicant and tenant account flows with
FaddeBo branding and domain e-mail addresses.  
Completed: centralized role routing, owner bootstrap, staff password setup,
confirmation resend, password reset confirmation, role-aware dashboards and
navigation, new logo assets, homepage copy, public route removal and forward
migration.  
Next exact step: run the commands and ten runtime checks in
`docs/ACCOUNT_AND_EMAIL_SETUP.md` against Supabase staging.

## TASK-0007

Priority: P0  
Status: COMPLETE IN SOURCE; RUNTIME VERIFICATION PENDING  
Goal: make staff roles, tenant/person views, apartment media and fault reports
consistent across superadmin, property-manager and tenant portals.  
Completed: exact role labels/descriptions/permissions, organization-scoped
session roles, protected custom roles, person/staff role display, co-tenant unit
views, listing media upload, fault-report attachments, e-mails and portal
visibility, plus static regression verification.  
Next exact step: apply `20260804120000_role_context_consistency.sql`, run
`npm run ci`, then execute `FADDEBO_KONSEKVENSRAPPORT.md` in staging.
