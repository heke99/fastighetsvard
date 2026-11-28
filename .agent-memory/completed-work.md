# Completed Work

## 2026-11-28 — O implementation and final local acceptance

Completed the explicitly defined operational O scope on top of the already
released UX continuation and concurrent main PR #25. See
[the O report](ux-stage-o-2026-11-28.md) for scope/provenance and
[the runtime record](ux-runtime-verification.md) for executed scenarios.

- Shared staff/tenant maintenance status labels now cover lists, detail,
  history, person cards and tenant email without changing domain transitions.
- Canonical metadata and exact permissions for 13 system roles are preserved
  by an ID-stable reseed. The real rollback SQL test passed with two seed
  executions and preserved custom roles. Production's 13 system roles and 118 migration versions already
  matched source; no new production migration or reseed is needed.
- Environment examples and OpenAPI now describe actual supported values and
  existing 409/503 idempotency behavior. The stronger existing API uncertainty
  protections are retained; PR #2's older code is not merged.
- Real browser testing exposed and repaired consent loss during React's
  native form reset and ambiguous UTC signing expiry. The full corrected OTP
  recovery/resend/consent/signature chain passed on final production build 157
  without diagnostic injection. Signatures bind the canonical authenticated
  person, version, document hash and challenge.
- Ordinary worker completion has bounded, non-sensitive event logging with
  the existing HTTP response/status preserved.
- Final unit run: **646/646 tests, 91 files PASS**. Typecheck, lint, grants,
  account/login/consistency checks and final production build passed.
- **30/30 distinct documented browser scenarios** have passing evidence.
  All nine areas affected by the O/PR25 integration passed; the last signing
  run had zero browser JavaScript errors. Unchanged database/RLS/concurrency
  boundaries retain the existing 118-migration, 38-suite and 8+5 race evidence;
  main PR25 passed its expanded SQL/CI gate and O adds a separately executed
  seed suite. The final O CI runs all 40 SQL suites together.

Resend DNS and external delivery are explicitly deferred by the user. Local
captured OTP is not external delivery proof. The original UX-001–280 list is
unavailable; O is the documented new operational scope, and the separate FAD
register is not reclassified. Hosted CI/merge/production outcomes are recorded
only after verification in [PR #20](https://github.com/heke99/fastighetsvard/pull/20)
and the O PR, so a source checkpoint never invents future release evidence.

## 2026-11-28 — Consolidated UX implementation and local acceptance

Completed the concrete documented UX continuation across administration,
property/unit/listing/media workflows, maintenance and contractors, people and
applications, signing/notices, resident documents/inbox/invoices, settings and
public/mobile navigation. The exact implementation and scope boundary are in
[the consolidation record](ux-consolidated-2026-11-28.md).

Executed local gates:

- 577 passing tests in 73 Vitest files on the final application sources.
- Typecheck, lint, function-grant guards and production build passed.
- Clean replay of 118 application migrations after real Auth/Storage setup;
  all 38 SQL regression suites passed in one continuous run.
- Eight real two-session command races and five media cleanup/adoption races
  passed, including final PT409 behavior and legacy-worker denial.
- All 27 distinct rendered-browser acceptance scenarios have PASS evidence.
  The final affected maintenance batch passed 3/3 with zero JavaScript errors,
  covering real navigation, exact personal read receipts, lost replies and
  concurrent unread messages, manual date conflicts, permission denial and
  preservation of unsent form input.

Runtime details and evidence boundaries are in
[the runtime record](ux-runtime-verification.md). Local captured mail/OTP does
not establish external provider delivery. The original individual UX-001–280
register/group O remains unavailable; no numbered completion count is invented.

At this source checkpoint the new work has not yet triggered CI or changed
production. [PR #20](https://github.com/heke99/fastighetsvard/pull/20) records the
subsequent exact-head CI, forward rollout, merge and live deployment outcome.

## 2026-07-25 — Baseline and FaddeBo identity

STATICALLY VERIFIED: FaddeBo brand/legal-entity separation, migration backfill,
configuration, seed/bootstrap, customer copy and automated brand assertions.

## 2026-07-25 — Canonical data access

SOURCE VERIFIED:

- replaced the generic full-table adapter with 17 scoped repository modules;
- moved multi-row administrative, portal, staff, tenant and integration writes
  to locking/idempotent PostgreSQL RPC commands;
- added forward migrations for catalog reads, maintenance, portal operations,
  provisioning, payment/customer/tenant imports, metrics, invitations,
  webhook delivery and external invoices;
- deleted `src/lib/db.ts`, `src/lib/database-schema.json` and
  `src/lib/counters.ts`;
- added regression guards against adapter imports, fake transactions and
  wildcard projections.

## 2026-07-25 — Final source verification

VERIFIED on Node 24.14.0/npm 11.9.0:

- lint passed for 29 canonical migrations;
- TypeScript typecheck passed;
- 40 of 40 Vitest tests passed;
- Next.js 15.5.20 production build passed;
- concurrency primitives passed static inspection.

NOT RUN: database migrations, DB integration, RLS, Storage, real parallel
transactions, E2E, providers or deployment.

## 2026-08-03 — Account and FaddeBo presentation hardening (source/static)

- centralized owner, staff and applicant dashboard routing;
- added owner bootstrap and owner-only privileged role assignment;
- changed staff creation to self-selected password via activation e-mail;
- added signup confirmation resend and confirmed-password recovery form;
- separated applicant and tenant portal navigation/dashboard content;
- aligned support/privacy/leasing to `info@faddebo.se` and fault reporting to
  `felanmalan@faddebo.se`;
- installed supplied FaddeBo logo assets and updated shared identity/icons;
- removed public Till salu/Parkeringar navigation and added redirects;
- added exact requested homepage copy, migration, tests and setup guide;
- static lint passed for 30 migrations and bootstrap script parsed successfully.

Runtime Auth/e-mail/database verification remains open and is not counted as
completed.

## 2026-08-04 — Roles, tenants, listing media and fault reports (source/static)

- synchronized 13 system-role names, descriptions and exact permissions between
  TypeScript and PostgreSQL;
- exposed exact personal/staff roles in the admin header, user catalog and
  person/tenant catalog, including inactive portal-account status;
- made organization-specific custom roles first-class staff roles, required an active same-organization actor with `roles:create`, and blocked non-superadmins from creating wildcard roles in both app and database;
- organization-scoped role/person data returned by `current_user_context()` and filtered in person-list role hydration;
- permission-gated tenant import, registration and invitation controls;
- displayed primary and co-tenants on units from active contracts;
- added canonical apartment/listing image and floorplan upload through
  `listing-media` Storage and `UnitMedia`;
- completed tenant-to-staff fault-report flow with private attachments, portal
  visibility, shared fault-report e-mail, tenant receipt/status e-mail and
  post-commit failure isolation;
- added a 27-check consistency verifier and extended CI wiring/tests.

Executed static gates passed. Dependency-backed typecheck, Vitest, build,
database, RLS, Storage and provider checks remain pending and are not claimed.
