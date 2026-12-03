# FAD246 durable integration sync — 2026-11-30

Scope: implementation of persistent recovery for accounting sync jobs. This
record contains implementation evidence, not a copy of the private audit. The
original acceptance remains open until database and staging gates are executed.

## Changes

- `20261130130730_sync_job_recovery.sql` adds a managed lifecycle to existing
  `IntegrationSyncJob` and service-only, RLS-enabled `IntegrationSyncItem`.
  PENDING plus nextAttemptAt covers queued/retry work. RUNNING has a 90-second
  claim and heartbeat. Existing terminal status vocabulary is retained.
- One active managed job per connection. Enqueue/resume serialize through the
  connection. Claim uses row locks and SKIP LOCKED. Every checkpoint, domain
  command, acknowledgement and settlement checks the current token and expiry.
  Deterministic conflicts use PT409, preserving the existing PostgREST rule that
  custom business failures must not use retryable engine SQLSTATE 40001.
- Canonical invoice/payment/review functions remain the domain engine. A fixed
  operation allowlist stores a result receipt in the same transaction as its
  domain command. Lost responses replay original results. Changed commands for
  the same receipt key are rejected. Customer mappings preserve established
  references and exclude protected persons.
- Immutable pages are unique by job/domain/externalId with checked cursors,
  bounded to 100 rows/2 MiB in SQL and 50 rows in the worker. A row is limited to
  128 KiB. The worker processes 20 rows/batch, at most 20 cycles/job, five
  jobs/request and 20 seconds requested budget. Provider reads time out at
  10 seconds or the remaining request budget. In-flight database calls finish
  under database locks; request termination leaves an expiring durable lease.
- Provider/settings fingerprints are checked under a connection share lock
  before mutations. Changed source configuration requires a new sync job.
- Temporary row, source and setup errors use bounded exponential delays. Five
  failed attempts become explicit failed work. Other source domains continue.
  Manual resume preserves successful receipts and resets failed work only.
- Existing cron and admin action share the worker. Admin receipts distinguish
  queued/running/completed states and expose safe phase/count progress and
  scoped resume for integrations:update users.
- Successful row payloads are removed immediately. Failed payloads/provider
  checkpoints expire 30 days after terminal completion. Each claim sweeps at
  most 500 payloads and 10 checkpoints; scoped claims restrict cleanup to their
  organization. Status/count history and minimal result receipts remain.
- Legacy active jobs older than 24 hours are retired in batches of 100 by the
  claim/cron path with a system audit. Counts and domain data are preserved.
  Recent legacy jobs remain active. The old finish helper accepts only active
  unmanaged jobs, so a late finish cannot overwrite retired status. A new
  managed run reconciles canonical external identities after legacy failure.

## Executed locally

- Node 22.16.0 / npm 10.9.2 toolchain.
- `npm run typecheck`: PASS.
- `npm run lint`: PASS, including migration and explicit RPC ACL checks.
- Targeted Vitest: 50 passed across integration-sync-worker,
  integration-sync-context, webhook-worker, sync-completion-and-work-orders,
  integration-review-protection and admin-uiux-completion.
  Includes 500 cursor records over bounded invocations, independent domain
  failure, stale worker no writes/settlement, invalid-row isolation, provider
  timeouts/page limits, concurrent async contexts, canonical dispatch and audit
  redaction. These unit tests do not prove PostgreSQL transaction behaviour.
- The real PostgREST file is skipped without isolated local fixture environment
  variables. No local SQL or PostgREST acceptance pass is claimed.

## Required gates

1. Database CI automatically runs
   `supabase/tests/verify_integration_sync_recovery.sql`: real invoice/payment
   commits, lost-response replay, expiry before first row/between commit and
   acknowledgement/after final commit, stale fencing, source edits, partial
   resume, backoff, ACL/retention, old-vs-recent legacy status, and 500 canonical
   customer mappings/ten pages with mid-run reclaim. Rollback-only.
2. Add `scripts/fad-sync-recovery.test.ts` to the fixture-backed command in
   `scripts/e2e-auth.mjs`. Actual local PostgREST tests five concurrent enqueues,
   two claims, a lost row acknowledgement, and 500 registered mock-provider rows.
   It checks exact persisted/domain counts and emits safe timing metrics.
3. Combined PR build and admin UI verification of queued/failed progress,
   permission/organization isolation, resume and clean-only lastSyncAt updates.
4. An external accounting-provider staging rehearsal needs an installed adapter
   and configured staging credentials. Only mock is currently registered.
   Synthetic checks must not be represented as external-provider acceptance.

No production business rows, external messages, DNS or public originals were
used in local implementation checks.

## FV-GR-087 köprogression, 2026-12-03

En körning kunde stanna när första jobbet gällde en inaktiv anslutning eller
en ändrad datakälla. PostgreSQL sparade `FAILED` och returnerade samma
`NULL` som för en tom kö. Den schemalagda workern väntade därför till
nästa körning med övriga jobb.

`20261203123190_continue_sync_after_discarded_claim.sql` lägger till en
explicit signal för ett avslutat jobb som aldrig fick ett arbetarlås.
Workern räknar felet och fortsätter inom sin befintliga jobb- och tidsbudget.
Den tidigare signaturen kan användas av föregående apprevision under
utrullningen. Lägg på migrationen före apprevisionen.

- Lokalt PostgreSQL med `service_role` verifierade gammal och ny signatur,
  organisationsavgränsning, inaktiv anslutning, ändrad källa, nästa körklara
  jobb och tom kö. Recovery-sviten och explicita funktionsgrantar gick också
  igenom. Fokuserade tester för integration- och webhookworkers gav 25 gröna.
- En faktisk lokal schemakörning via `GET /api/internal/webhooks/process`
  avslutade båda gamla jobben utan arbetsförsök och slutförde det körklara
  jobbet i samma anrop. Endast mockanslutningen fick `lastSyncAt`. Det
  befintliga HTTP 503-svaret signalerade de två felen och redovisade samtidigt
  den slutförda synken. Båda PostgREST-signaturerna fungerade i samma miljö.
- Chromium på `/admin/integrationer` med `integrations:read` visade två
  misslyckade och ett slutfört jobb. Inget återupptagningskommando visades för
  läsrollen. Verifieringen använde syntetiska uppgifter och mockleverantören.
