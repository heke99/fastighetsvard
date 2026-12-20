# FaddeBo flow review — local checkpoint 2026-12-20

Base 154a866170cc3a9534665b4e030b17064bc279a0, branch fix/flow-regressions-20261220.
The F01–F76 review IDs are separate from the legacy FAD register. No merge,
delivery, production SQL, external mail, account changes or live uploads.

The local change touches F01–03, F12–16, F36, F40–41, F43, F46–47, F52–56,
F59–65, F68–69 and F72–76. It does not close these issues in production.
The remaining 43 have no implementation in this patch. F14 only offers a
new operation on confirmed conflict and links to history. F61 only detects
duplicates within a selection. F73 handles refreshed props, not a simultaneous
edit without refresh. F74 checks the previous preview but needs server-bound
proof for cross-request integrity. F76 still needs a binding cover choice.

Apply migrations to an isolated copy first. Migration 20261220120000 retires
the single-argument deletion RPC, requiring the reviewed ordered IDs. Stop
media deletion during transition and verify the PostgREST schema cache and
the updated scope/grant tests before reopening it. 20261220120100 adds
a stored computed positive debit flag, requiring a rewrite cost check.
20261220120200 validates new portal requests after existing receipt lookup.
It preserves the transactional webhook wrapper. Review pending old-client
replays across payload normalization. Never silently correct past consents.

Passed locally: 1,631 tests in 167 files, typecheck, lint/function grants,
consistency, static concurrency checks, Next production build and renderer
check with existing generated images (no repeat of external photo download).
Isolated browser component checks at 390/1440 and selected PGlite checks
are in the companion verification bundle. Only synthetic data and mocked
dependencies. No full Supabase migration, parallel connection test, live
RLS/Storage or integrated authenticated E2E run.

Resume with fixed-end-date guards F27/28 and state transitions F48–51.
Create two-session regressions for rebooking and replaced work reports.
In parallel priorities include F66 storage reconciliation and F70/71 versioned
profile saves. Recheck F01 against PostgREST and F02 against billing fixtures
before release. For each new regression, link to the source ID, reproduce
before patching, retest both neighbors and include rollback/readback evidence.
See the standalone 76-item remediation register for acceptance checks.
