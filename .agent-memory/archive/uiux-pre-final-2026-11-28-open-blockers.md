# Open Blockers

## Current original UI/UX task

Original280 short titles have been recovered and are individually tracked in `uiux-completion-matrix.json`; their detailed criteria are derived and labeled. Earlier archive/list-unavailability statements below are historical. Consolidated new-build browser, database and release acceptance is in progress; source-only rows are not marked accepted. Read the final owner evidence reports for actual outcomes. Resend DNS/external delivery remains user-deferred. Emergency contact controls use configured numbers only, with a clear fallback when none exists.


## Current O scope and evidence boundaries — 2026-11-28

The historical archive/environment blockers below are not the current task
status. The canonical Git clone, locked dependency installation, real local
PostgreSQL/Auth/Storage and rendered browser are available. See
`ux-runtime-verification.md` for executed results and
`ux-stage-o-2026-11-28.md` and the
[canonical PR release journal](https://github.com/heke99/fastighetsvard/pull/20)
for O's current release status. The original UX release and its eight forward
migrations are already delivered; production has the exact 118-version set.

The original detailed UX-001–280 list and definition of group O are unavailable.
O is now explicitly defined as operational closure in the linked report;
grouped evidence still cannot prove closure of missing numbered criteria.
The separate FAD register retains its own unresolved entries.

**User-deferred:** Resend sender DNS and actual external delivery. Read-only
inspection found the sender domain unverified and no sent/delivered volume
in the inspected period. No DNS or mail configuration was changed. This
known limitation is recorded and does not block the user's authorized
remainder of O. Captured local OTP is not provider-delivery acceptance.

Physical-device coverage, all browser engines and a full backup/PITR restore
are not established by browser viewports or local database replay. Do not
claim those outcomes. Actual local failures must be repaired and the affected
scenario rerun before O's local gate is marked green; see the live runtime
evidence record rather than treating an earlier passing unit suite as proof.

O's actual signing failures are now repaired and verified in final browser
job 159 on production build 157, with no diagnostic override. All nine affected
areas and 30 distinct documented browser scenarios have passing evidence;
646 unit tests in 91 files, typecheck and static gates passed. No known local
O implementation blocker remains. CI and hosted release results are separate
and must be read from the canonical journal above.

## Historical blockers

## BLOCKER-0001

Severity: P0  
Status: RESOLVED AND VERIFIED IN SOURCE  
Affected flow: legacy reads and administrative/integration writes  
Resolution: all callers use scoped repositories or atomic PostgreSQL RPC
commands; `src/lib/db.ts`, its generated schema metadata and counter shim were
deleted.  
Evidence: lint guard, 40 passing tests, typecheck and production build.  
Remaining gate: exercise the replacement queries/functions against PostgreSQL.

## BLOCKER-0002

Severity: P0  
Status: RESOLVED IN SOURCE; DATABASE VERIFICATION PENDING  
Affected flow: all customer-facing and legal surfaces  
Resolution: Brand model, FaddeBo configuration/copy, preserved legal identity,
seed/bootstrap and automated assertions were added.  
Remaining gate: execute and verify the forward migration against Supabase.

## BLOCKER-0003

Severity: P1  
Status: PARTIALLY RESOLVED 2026-08-14  
Affected flow: DB/RLS/Storage/concurrency production gate  
Resolved: hela kedjan är applicerad i `dmigdfbvudzexvdnbvrj`, migrationshistoriken
är registrerad, och behörighetsytan är verifierad med negativa körningar mot det
publika API:t (`anon` nekas samtliga administrativa RPC:er och all tabelläsning,
katalogvyerna svarar `200`).  
Remaining: `npm run db:verify` och `npm run test:rls` kräver psql, och äkta
parallellitetstester kräver en separat testdatabas som kan skrivas sönder.

## BLOCKER-0004

Severity: P0  
Status: RESOLVED 2026-08-14  
Affected flow: release traceability and deployment  
Resolution: arbetet sker i den canonical klonen `heke99/fastighetsvard` på
branchen `claude/system-audit-hardening-rl6mgs` med fullständig Git-historik.

## BLOCKER-0005

Severity: P0  
Status: BLOCKED — EXTERNAL AUTH/E-MAIL CONFIGURATION REQUIRED  
Affected flow: registration confirmation, staff activation and password reset  
Problem: Supabase Site URL/redirects, custom SMTP and Resend DNS/API credentials
cannot be proven from source.  
Required resolution: configure the production-like staging environment per
`docs/ACCOUNT_AND_EMAIL_SETUP.md` and execute all account flow checks.  
Acceptance criteria: verified sender identity, successful delivery, valid
callbacks, expired-link handling and correct role-specific dashboard routing.

## BLOCKER-0006

Severity: P0  
Status: BLOCKED — RUNTIME ACCEPTANCE REQUIRED  
Affected flow: exact staff roles, apartment/listing media and fault reports  
Problem: the latest migration, Storage uploads and Resend e-mails have not been
exercised against the target Supabase/Vercel environment.  
Required resolution: apply all 36 migrations, configure Resend, run the current
CI gate and complete the role/listing/fault-report acceptance matrix.  
Acceptance criteria: custom roles route correctly; wildcard protection holds;
media appears on the public listing; a tenant submission appears in both
portals with downloadable private attachments; internal, receipt and status
emails are delivered without duplicate records on provider failure.
