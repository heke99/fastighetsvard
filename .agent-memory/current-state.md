# Active FAD completion — 2026-11-30

PR65/main `a011e55d249cc7db811cf57236aa11e8ca9b1b4b` is live on all three aliases at `dpl_8Biu5FSf9UcQQkRwVeoQYiEbzvXf`. All four main CI jobs succeeded in run 46491262166; production migration names/versions equal Git exactly (139/139). The next 15-ID batch is described in `fad-eleventh-batch-15-2026-11-30.md`; require exact-head CI and deployment readback before claiming production. Previous baseline follows.

PR52/main `104127b997b18e5a54dcd7a3ec331b2acfe84e6d` passed all four CI jobs in run46419795492 and is live on the two FaddeBo domains through READY deployment `dpl_6GSYdFUX1aUHEaBcvaN2myW3gXyq`; 15 anonymous smoke checks passed. Production has134 applied migrations, ending `20261130104252 public_intake_service_catalog_reads`.

All252 original findings/closure requirements are recovered privately. FAD001 remains paused; all other findings retain individual acceptance gates. Current implementation batch: resumable tenant imports154, private responsive images150/media recovery189, bounded API telemetry201, durable economic sync246, parsed PDF247/full immutable signing packages248 and complete portal detail relations. Local targeted tests are recorded by domain; combined SQL/Auth/Storage/browser CI and new production migrations remain pending. See the indexed20261130 domain checkpoints.

## Previous checkpoints
## 2026-11-30 — FAD246 durable sync implementation

See `fad-246-durable-sync-20261130.md` for new job leases, transactional command
receipts, bounded worker/resume and precise verification boundaries. Local
typecheck/lint/targeted unit tests pass. Real SQL and local PostgREST volume/
concurrency acceptance are prepared for the combined PR CI and remain unverified
until that run. External accounting-provider staging acceptance is separate.

## 2026-11-29 — FaddeBo email templates and connections

PR33 is merged as `809ff6ec7ed997d3ba327039519eb29967eefdaf` and is included in
the observed production revision `c9349bfda93d81cfb45a4e32d444a2df73c6bbe8`.
Its final four CI jobs passed with 910 unit tests, 7 Node tests and 48 SQL suites.
The production inventory contains 128 matching canonical migrations; the portal
mail migration is already applied. Preserve the concurrent FAD work.

Hosted Auth is configured and read back: 13 exact HTML bodies and subject lines,
7 enabled security notifications, sender `FaddeBo <info@faddebo.se>`, Site URL
`https://www.faddebo.se` and 8 redirect entries. Existing Strato SMTP at
`smtp.strato.com:465` and its credentials are preserved. Email confirmation and
secure email change remain enabled; no Auth Hook is configured.

Read `email-rollout-20261129.md` and the PR33 journal for the evidence and exact
continuation. Resend still reports all four sender DNS records as `failed`.
The portal flag is absent in production and therefore defaults off. No real
inbox delivery has been tested through either provider; the 35-template gallery
uses synthetic data. These are the remaining email evidence boundaries.

## 2026-11-29 — FAD-250 parallel signing quota

Twelve parallel clients against disposable PostgreSQL 17 received exactly
five allowed and seven denied responses from the production rate limiter.
The existing SQL suite also verified person isolation and window reset.
The CI E2E now repeats the parallel test against local Supabase. The
verification covers the backend signing-code quota.

## 2026-11-29 — FAD production and webhook fan-out

Production domain `www.faddebo.se` was moved to the tested main revision
`4e4e9cae4e93f62bd9474452c2861cde63921d50`. Vercel resolves the domain
to READY deployment `dpl_J7biZSWYkigZcf7gsjGTpZhZYxZN`. Public home and
listings returned 200; anonymous admin redirected to login.

The direct webhook dispatch path now reads its scoped active subscriptions
by ID keyset before issuing the existing idempotent delivery insert. Its
tests cover a one-row server cap and a later-page failure with zero writes.
Continue with the original register and separately record final acceptance.

## 2026-11-28 — FAD after the O release

FAD-148/185: application members, contract parties and organization-scoped
person hydration use ID keyset pagination. The unit list also pages active
contracts, tenant parties and person records. The person list pages staff
accounts and role assignments. Repository regressions with a one-row cap
verify complete relations, protected identities and role-name scope.
The person list also pages active tenancy relations. It filters active
contracts and scopes embedded contract and unit records in PostgREST.
Other bounded relations remain in the FAD register.

FAD-247: publishSigningSource validates the PDF header and terminal EOF on
each file before accessing storage or the database. Targeted tests verify
truncation and invalid headers. Recover original acceptance before closing
the finding, especially if internal document structure must be validated.

FAD-203: the manual retry is organization-scoped on read and update. The
conditional update preserves successful delivery evidence, including when
delivery completes between read and update. `tests/webhook-redelivery.test.ts`
covers the recovered criterion with an in-memory database double. A real
queue/provider acceptance run is still outstanding.

FAD-201: `authenticateApiRequest` skips lookup on empty credentials and projects
only required key fields. Tests verify revocation stays effective on the next
request. The original latency or query-count target is still missing.

FAD-146: GitHub main CI run 46192254743 passed all four release checks.
The branch is unprotected. GitHub returned HTTP 403 on the branch-protection
write. Resume with repository administration access to require PRs and the
`verify`, `database`, `e2e` and `security` checks. Then recover the original
criteria for undocumented FAD IDs and continue from the FAD register.

## 2026-11-28 — Etapp O och kanonisk produktionsstatus

Aktiv leveransomfattning är [operativ etapp O](ux-stage-o-2026-11-28.md),
ovanpå den redan levererade dokumenterade UX-fortsättningen. Användaren har
uttryckligen auktoriserat slutförande, merge och produktion. CI avvaktar den
sammanhållna implementationen och lokala slutacceptansen.

**Implementation och lokal slutacceptans är klara:** 646 tester i 91 filer,
30 distinkta dokumenterade browserfall, slutbuild, typkontroll och statiska
grindar är godkända. Samtliga nio berörda områden efter PR #25 har färska
godkända bevis. Slutlig signering kördes på build 157 utan diagnostiska
ingrepp. CI/merge/produktion får endast markeras från den separata faktiska
leveransjournalen nedan.

- PR #20 och #24 är mergade och produktionsverifierade på
  `13de537f444eab535ebd0f5b5f1a472938014e7b`; main-CI 302 är grön. De gamla
  instruktionerna nedan att först pusha PR #20 eller applicera dess åtta
  migrationer är därmed historiska och ska inte utföras igen.
- Den parallella PR #25 mergades därefter till
  `5250b218f255a3009731ada28fed641573579826`. `release/ux-stage-o` inkluderar
  den huvudgrenen och bevarar samtliga rättningar. O:s slutkontroller avser
  den integrerade källkoden.
- O omfattar rollriktiga felanmälningsetiketter, kanonisk och ID-bevarande
  systemrollsseed, korrekta miljöexempel/OpenAPI-kontrakt,
  signeringsåterhämtning, avgränsad cron-loggning samt releaseavstämning.
  Detaljer och faktiskt körda resultat finns i etapprapporten och
  [runtimejournalen](ux-runtime-verification.md).
- Produktionens 118 migrationsversioner/namn och 13 kanoniska globala
  systemroller har jämförts utan avvikelse. O kräver ingen ny migration,
  produktionsreseed eller ändring av verkliga poster.
- **Resend-DNS och extern e-postleverans är uppskjutna på användarens
  uttryckliga begäran.** DNS eller avsändarinställningar ska inte ändras som
  en del av denna leverans. Lokala OTP-flöden är separat verifierbara.
- Den ursprungliga UX-001–280-listan och dess O-definition är inte tillgängliga.
  Den nya operativa O-definitionen är explicit; ingen originalacceptans
  rekonstrueras och det separata FAD-registret omklassificeras inte.

**Kanonisk releasejournal:**
[PR #20](https://github.com/heke99/fastighetsvard/pull/20) är platsen för den
efterföljande O-releasens faktiska PR, merge-SHA, CI och produktionsbevis,
som registreras först när respektive utfall har verifierats.
Den källkodsbundna checkpointen ska läsas tillsammans med journalen. Om den
visar verifierad produktion ska O inte startas om på grund av äldre
pre-commit-text längre ned.

## Historisk konsolideringscheckpoint — före leveransen av PR #20

This checkpoint supersedes the historical progress entries below for the
active UX task. See [consolidated scope and release gates](ux-consolidated-2026-11-28.md)
and [executed runtime evidence](ux-runtime-verification.md).

- Canonical repository is `heke99/fastighetsvard`; active branch is
  `ux/portal-foundation-stage-a`, PR #20. Main
  `34b1d1be975c7f89da989d99a2094aa068dd3333` was merged locally as `3153bf4`;
  concurrent FAD remediation remains intact.
- The user asked for the whole documented UX continuation, with CI deferred
  until consolidated completion. The work includes administration/search,
  property/unit/listing/media, maintenance/contractor, person/application,
  signing/notice, resident documents/inbox/invoices, settings and public/mobile
  flows. Final staff unread/service-deadline and HTTP conflict corrections are
  included in that continuation.
- Verification uses the required Node 22.16.0, a disposable real PostgreSQL/
  Supabase Auth/Storage stack and rendered Chromium. Final exact-source results
  and any remaining gates are recorded in the linked runtime file and PR.
- Original UX-001–280 acceptance text and a definition of group O are
  unavailable. Do not invent a count of individually closed criteria. This
  work does not replace the separate FAD status register.
- At this pre-commit checkpoint no new CI, hosted migration, push or production
  deployment has been performed. Local gates passed: 577 tests in 73 files,
  118 clean migrations, 38 SQL suites, 27 browser scenarios, 8 command and 5
  photo races, typecheck/lint and production build. Continue with one
  consolidated push, final-head CI, forward database rollout, PR merge and
  exact-deployment smoke. The PR release record is authoritative for later
  hosted outcomes; do not infer release from this source checkpoint.

## Historical state below

## 2026-11-28 – Stage D merged; full 252-ID evidence reconciliation

This entry supersedes older progress headings. Stage D PR #8 merged as a609d7b9d4d0106d74e5313669082d965bc2813b. No new database migration; main/prod migration version set compared and exact 108/108 match. Corrected D revision 317d23a1a1e2ff8a1adf9e81c16143a56d187f25 passed verify (267 unit tests, 48 files, lint/typecheck/build), security and preview 6/6. Database passed on previous D revision with identical migration chain; final exact-head CI database/E2E not complete at merge. Production deployment for D was BUILDING at initial check. See [FAD-001–252 status register](fad-status-001-252.md): 93 code/investigation items (55 partial/under-specified + 38 without documented fix), 116 acceptance/reverification items (88 code-fixed + 28 historically fixed), 42 targeted verified, 1 paused. This is an evidence reconciliation, not a claim of 252 new acceptance runs. Missing original detail for FAD-197–252 remains an evidence gap. Continue in order from the register, do not restart from scratch.

## 2026-11-28 – Stage C released, Stage D next

This entry supersedes older progress headings.

- PR #7 squash-merged as 142f384dc0ad702c1430eafd818ae2c106441625; Vercel production deployment EjTeBs7VD2LUrV5SuTs7e42SKQUV READY. Seven page/redirect smoke checks passed on the exact production deployment; anonymous CSV export denied with HTTP 403.
- Production Supabase 108 migrations. Migration 20261128144049_stage_c_protected_identity applied; exact SQL compared with GitHub and migration history normalized to canonical version. Schema, RLS/audit, strict RPC grants and the three protected report/API views verified. No DNS changes. Existing 20261128143547 ACL migration only gained transaction wrappers in repository; no old migration replay.
- CI 46156456491 database (30 suites), security and E2E passed. CI 46156856798 passed lint, typecheck, database and security, 262 unit cases passed; one test failed because its ExternalReference mock lacked .order(). Corrected in 6d990ce47779e7c29c2664d9105acbe50fb9c25a (test-only). Two exact-source invoice pagination tests passed independently via a minimal local Node/TypeScript harness, not full Vitest. Final branch CI 46157571998 was cancelled; release used combined evidence, not a fully green final run. Check main CI separately.
- Parallel staging test: two concurrent requests with identical idempotency key yielded one processing claim and one operation_already_processing rejection; synthetic fixture cleanup verified. This is not comprehensive load/concurrency coverage.
- Stage C six touched FAD IDs: 143, 148, 156, 160, 185, 241 (some partial or regression-only). Remaining: full authenticated recovery/role/browser/email and outbound TLS acceptance; protected identities in all other data flows; remaining capped history and relation lists; real concurrency and load tests across other domain operations; individual reconciliation of all 252 findings. Existing Supabase advisor groups remain for further review; FAD-01 still paused. 
- Stage D priority: paginated historical portal invoices and maintenance records (FAD-148 and remaining FAD-161 acceptance), then other open list/identity/integrity findings. Do not restart or count test cases as distinct findings.

## 2026-11-28 – Stage B merged and database rollout complete

This entry supersedes all older progress headings below.

- PR #6 squash-merged to main as ea3a85a5281481de84c20cadf8dab61efd0406a5. Vercel production deployment 36HK7qQNSKTCy2nxPtQvW1Pn2g4N reached READY. The only subsequent functional change is the forward database ACL correction in 59de2bf18b8c5278583359e378c96bda4637a629.
- Production Supabase: 107 migration versions, including 20261128132857_remediation_stage_b and 20261128143547_restrict_legacy_termination_rpc. Exact stored SQL was compared with repository source; stage B ledger normalized to canonical version. No DNS changes or historic contract/signature deletion.
- Production schema, RLS/audit and strict function ACL tests passed. A production-only legacy cancellation grant was discovered during post-release verification, removed in the forward migration and checked again. Version-guarded staff entry point remains accessible to authenticated users and enforces authorization.
- Stage B app code: CI run 46152536726 verify and security passed (234 tests, 44 test files, typecheck, production build); database failed only at the second grant allowlist before the final test correction. The amended test passed in staging. All 29 SQL suites had passing evidence across staging (28) and that CI run (retention suite). All four public smoke routes passed on exact branch revision 0320961641fb273a08faa81b740a91942ef18245. Final branch CI 46155117591 was cancelled, so this is combined evidence, not an all-green exact-revision CI claim. Check current main CI and production smoke.
- Stage B touches 27 previously tracked FAD items, including partial fixes: 32, 41, 54, 70, 110, 138, 143, 148, 149, 152, 155, 166, 178, 185, 187, 188, 200, 212, 213, 214, 216, 217, 220, 223, 225, 227, 232. Additional accounting API validation, mail lease and uncertainty fixes are included; do not count as individually closed FAD IDs without matching acceptance.
- Remaining: reconcile all 252 findings individually, continue unresolved high-priority items (including FAD-160 and 241), complete protected-person/export, pagination and concurrent-update acceptance where partial, run authenticated desktop/mobile and email delivery tests with disposable accounts, real parallel DB tests, review existing Supabase advisor warnings and add controlled uncertain API reconciliation workflow. FAD-01 remains paused. Do not restart from scratch or reopen previously fixed issues unless a regression is proven.

## 2026-11-28 – Stage B continuation (not released)

- FAD-216: classified the new pending-termination RPC in static and database grant allowlists. Prior CI failed at both gates because the new signature was missing; full rerun still needed.
- Maintenance mail: require a matching organization and active worker claim plus returned row when acknowledging delivery; regression for lost claim.
- Accounting push: invoice/payment batch validation now shares date, identifier, finite bounded amount and currency rules with accounting webhooks; bounded line count and text lengths, 29 parameterized/positive regression cases.
- API idempotency: addressed prior PR #2's unresolved unsafe replay risk; conservative UNCERTAIN state and expired API leases block replay; explicit external-identity batch retry retained. Added service-only RPC, SQL ACL/behavior and unit tests, and OpenAPI guidance. Migration changes are in the unreleased Stage B migration, not in production. Confirm old constraint and full clean-install/upgrade SQL suite before deployment. A manual reconciliation workflow for uncertain outcomes is not implemented.
- Do not count parameterized tests as distinct closed FAD findings. Existing Stage B changes were reported as touching 27 findings before this continuation; newly changed areas above still need individual acceptance against the master register. No merge, production migration, or live changes in this continuation.
- Next: check CI for exact branch head, fix failures, validate in staging and then merge/deploy only with correct migration rollout. Reconcile remaining FAD IDs and continue the requested 30-new-finding batch.

## 2026-11-28 – Stage A released to main; Stage B work

- PR #5 merged as e6786c03d9ec6b96389374805820cb3ec26eebc2; tree matches tested 7b67b2ae002e0fd1e04698942d5cd50890ae6d0e.
- CI run 46148709692: verify, database, security, e2e all success. 191 unit tests, 28 SQL suites, public smoke. Concurrency verification is static, not load testing.
- Production migration 20261128122923_remediation_integrity_guards applied; 105 migration versions match repo. New reply RPC service-only and unique active integration index verified. Deployment production dpl_2o3hQoYmBQ79Ey3MhFUiU8WijUfa was BUILDING when this checkpoint was written; verify live alias before closure.
- Stage B: FAD-232 invitation state/retry, FAD-149 embedded delivery count, FAD-185 webhook pagination partial. No Stage B production changes. Individual acceptance and remaining full register are still required.
- Next high priority: FAD-138 dedicated contract transitions, FAD-143 protected person projection and exports, FAD-227 optimistic concurrency, and full pagination.

## 2026-11-28 – remediation stage A (work in progress)

See [stage A implementation record](remediation-2026-11-28-stage-a.md). Work is on `remediation/fad-252-stage-a`, based on main `8b63f0276a4ecbc6a02a582aff9412ce8b7b7b44`. No production database changes or main merge. Release requires green CI on the final commit and verified migration/rollout plan.

# Current State

## Remediation under way

The 2026-11-27 implementation checkpoint and remaining gates are in [remediation-2026-11-27.md](remediation-2026-11-27.md).

Last updated: 2026-08-14 08:50 Europe/Stockholm
Last verified commit: branch `claude/system-audit-hardening-rl6mgs`
Current phase: behörighetshärdning, radering, anteckningar och index
Current task: runtime-acceptans med riktiga konton

## Production status

Databasen `Fastighetsvard` (`dmigdfbvudzexvdnbvrj`) kör hela migrationskedjan.
Migrationshistoriken är backfilld, så `supabase db push` fungerar framåt.
Behörighetsytan i PostgREST är verifierad mot det publika API:t: `anon` når
enbart de fyra katalogvyerna, och samtliga administrativa RPC:er svarar `401`.

Kvar innan skarpa personuppgifter hanteras: inloggade rollflöden per roll,
Resend-leverans och browserflöden enligt `docs/TEST_AND_RELEASE_GATE.md`.

## Current source status

VERIFIED 2026-08-14 i denna miljö:

- `npm ci`, `npm run ci` (lint, tre verify-skript, typecheck, 66 Vitest-tester,
  Next-build) – allt grönt;
- fyra nya migrationer applicerade mot databasen och verifierade med
  introspektion av ACL:er, policyer och index;
- negativa säkerhetstester mot det publika API:t med den publika nyckeln;
- Supabase security advisor: 119 -> 62 poster.

Detaljerad granskningsrapport:
`docs/audits/2026-08-14-systemgranskning-och-hardning.md`.

## Database status

40 forward-migrationer. De fyra senaste:

```text
supabase/migrations/20260814083350_least_privilege_grants.sql
supabase/migrations/20260814083604_foreign_key_indexes.sql
supabase/migrations/20260814094000_notes_and_media_lifecycle.sql
supabase/migrations/20260814095000_deletion_guards.sql
```

Dessutom `20260806190000_lock_function_grants.sql` från PR #4, som låser samma
behörighetsyta med exakta signaturer och lägger interna `service_role`-kontroller
i `write_audit_event`, `enqueue_outbox_event` och `claim_idempotent_operation`.

Samtliga är applicerade i `dmigdfbvudzexvdnbvrj`.

## Verification status

Kört och grönt 2026-08-14:

- `npm run ci` inklusive `scripts/verify-function-grants.mjs`;
- behörighets- och raderingskontroller mot den aktiva databasen, i en
  transaktion som rullades tillbaka;
- negativa körningar mot det publika REST-API:t med den publika nyckeln.

Kräver psql eller riktiga konton:

- `npm run db:verify`, `npm run test:rls`, `npm run test:grants`;
- runtime-acceptans i portalerna och Resend-leverans.

## Exact resume point

`npm ci` och `npm run ci` är körda och gröna 2026-08-14. Nästa steg kräver
riktiga konton och en körande app:

1. Logga in som ägare, fastighetsvärd och hyresgäst och verifiera att varje roll
   landar på rätt dashboard.
2. Skapa fastighet, objekt och annonsutkast, ladda upp bilder, sätt omslagsbild,
   ta bort en bild och kontrollera att filen försvinner ur `listing-media`.
3. Skriv en intern anteckning på fastighet, objekt, person och felanmälan och
   bekräfta i hyresgästportalen att den inte syns någonstans.
4. Skicka en felanmälan som hyresgäst och kontrollera post i båda portalerna
   samt Resend-leverans.
5. Försök radera en fastighet med objekt och ett objekt med avtal – båda ska
   nekas med begriplig förklaring.
6. Kör `npm run db:verify` och `npm run test:rls` mot en miljö med psql.

## 2026-11-29 — Original280 UI/UX release, PR30

All280 recovered UI/UX titles are locally accepted for production. The exact application source passed811 tests/108 files, lint, typecheck, the production renderer guard and all four PR-CI jobs in46206581952. The eight UI/UX migrations are applied in production:126 canonical migrations,8 matching stored SQL hashes and read-only schema/RLS/ACL/Storage checks PASS. Do not reapply those migrations.

PR31 adds only verification and documentation; application/schema/build evidence is unchanged. The current UI/UX release resume point is exclusively `uiux-release-current-state.md`, with `uiux-pr31-integration.json` and `uiux-release-database.json`. Final application promotion and hosted results are recorded in PR30 and the canonical PR20 journal. Resend DNS and external mail remain deferred. The earlier FAD entries above retain their separate scope and evidence.
