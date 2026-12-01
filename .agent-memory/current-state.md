# Current state — 2026-12-01

## Active continuation

The user asked to finish the remaining work. Merge and production delivery are
already authorized after the exact-source release gates. FAD-001, DNS changes
and external email remain deferred. Original requirements for all 252 findings
are recovered; neither this batch nor green CI implies blanket closure.

Canonical repository: `heke99/fastighetsvard`. PR #68 merged as
`f36ec8aaf295ee46ac2946fed553098cec3dde53` after verify, database, security and
e2e all passed on exact head `2882ca17d58a6836b3ac80e8c3424386341dbc09`
(run 46537663886). All four main jobs also passed in run 46539247986.

Last observed live baseline: PR #68/main
`f36ec8aaf295ee46ac2946fed553098cec3dde53`, deployment
`dpl_nbAwAfhWpwbsZRq15zDQwGivE39m`. All three aliases were read back to it;
home/listings returned 200 and anonymous administration redirected to login.
Production has 139 canonical migration versions/names, exactly matching Git.

## Completion source

Branch `fix/fad-thirteenth-completion-20261201` includes:

- FAD-196: owned pending transfer cases, explicit saved old-lease/date plan,
  separate atomic confirmation, canonical notice/move-out and idempotent audit.
- FAD-237: one effective isInternalTransfer flag across application, immutable
  snapshot, audit, receipt and offer, with explicit false preserved.
- FAD-220: current contractual occupancy shared by dashboard, report, detail
  and CSV, separate from operational statuses, with an explicit denominator.
- FAD-146: reviewed main ruleset and administrator instructions; activation
  and real enforcement evidence remain blocked by missing administration access.

Read `fad-completion-20261201.md`, `fad-internal-transfer-196-237-20261201.md`,
`fad-220-20261201.md` and `fad-146-enforcement-2026-12-01.md`.
Local integrated tests: 1250/1250 in 138 files, typecheck, lint (141 migration
files), email template checks/7 tests, static concurrency primitives and
whitespace checks passed. First CI installed all 141 migrations and passed 55
of 57 SQL suites, including occupancy; two test-fixture/allowlist failures and
a synthetic-UUID secret-scan finding were corrected. Require the complete
passing rerun and new browser journeys; see the completion checkpoint.

The completion PR description is the release journal for later exact-head CI,
production migrations, merge/main checks and deployment readback. Do not create
a commit only to record its own SHA, or repeat already applied migrations.

Historical source checkpoints are preserved in
`archive/current-state-before-completion-20261201.md`.
