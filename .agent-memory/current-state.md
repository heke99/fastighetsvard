# Current state — 2026-12-01

Prestanda för sökning, startsida, admin och Mina sidor följs i [leveransanteckningen](performance-20261223.md).

Local follow-up (2026-12-20) — see [flow remediation](flow-remediation-20261220.md) for branch-only changes, release limitations and next work.

The admin filter and contractor calendar follow-up is tracked in
[filter-navigation-2026-12-09.md](filter-navigation-2026-12-09.md).

The post-#101 release follow-up is tracked in
[protected-login-continuation-2026-12-09.md](protected-login-continuation-2026-12-09.md).

For the subsequent owner and listing launch review, see [owner-listing-launch-2026-12-03.md](owner-listing-launch-2026-12-03.md). It records the locally verified changes and what remains before advertising starts.

## FV-GR issue #89 continuation

The active draft is [PR #90](https://github.com/heke99/fastighetsvard/pull/90).
Read `fv-gr-first-batch.md` and the per-finding [journal in #89](https://github.com/heke99/fastighetsvard/issues/89).
Candidate `646a847` passed verify, database, security and E2E on exact
GitHub run 46752923827. Later changes require their own exact checks.
No FV-GR production migration or promotion was performed.

For FV-GR-052, run `scripts/verify-release-candidate.mjs` as described in
`docs/TEST_AND_RELEASE_GATE.md`. The real read-only production ledger matched
142 versions and names on `646a847`, with 40 pending candidate migrations.
For FV-GR-004 and FV-GR-008, the current app uses reviewed writes. The legacy
authentication grants remain for schema-first rollout and are ready for a
separate cutover after the older application and rollback target have retired.
For FV-GR-051 the current GitHub branch rules list is empty and integration
readback for branch-protection is denied with HTTP 403.

## Earlier FAD continuation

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
Production has 141 canonical migration versions/names, exactly matching Git.

## Completion source

PR #69 merged as `bdca7b375013d033f2d279e2fd225bf1e82956c3` and includes:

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
All four PR jobs passed in run46540935505 on exact head
e96e6459cc4bab77867d4b2f8d02059e385bd434:1250 unit tests,57 SQL suites,
and the new transfer/occupancy browser journeys. Both canonical migrations
were applied, their stored SQL SHA256s verified and the ledger normalized to
their Git versions.141/141 version/name pairs match. Production had no eligible
transfer recovery rows; Contract/Termination/MoveOut/InternalTransferCase counts
were all0 before/after. Expected service-only RLS/function advisor deltas only.

Final main run46542674451 passed verify/database/security but failed e2e with
React418 in the import resume flow. Its READY candidate
dpl_2m52CdytBwEk8hrDPeXtWzFUgCfZ was NOT promoted. Production remains PR68.
Branch `fix/hydration-replay-20261201` now carries the exact merged React
c18662405 hydration replay correction alongside the existing ping backport,
new negative/positive renderer regressions and emitted-build verification.
Read `next-react-hydration-replay-20261201.md`. Finish its exact PR and final
main gates before promoting the resulting READY production deployment.

The controlled application rollback drill from PR68 to the fully-green PR67
deployment and restoration to PR68 passed all three alias readbacks and smoke.
FAD146 still needs GitHub/Vercel administration login, rule activation/readback
and actual intentional-red merge/promotion enforcement proof.

The completion PR description is the release journal for later exact-head CI,
production migrations, merge/main checks and deployment readback. Do not create
a commit only to record its own SHA, or repeat already applied migrations.

Historical source checkpoints are preserved in
`archive/current-state-before-completion-20261201.md`.

## 2026-12-20 · Combined A–G checkpoint

Supersedes the interim 33-item checkpoint for this branch. 68 local changes across seven stages, including ten in G. See a-review.md through g-review.md for scope and residual checks. Combined lint and typecheck passed, 1706 tests passed in 178 files. PostgreSQL 17 applied 220 migrations with local Auth and Storage substitutes, 85 SQL suites and two multi-session checks passed. Browser checks cover isolated components with synthetic services. No remote release or live edits.
Next production build passed with a temporary single CPU, webpack worker, memory optimizations and disabled webpack cache. Used existing assets without prebuild. Original configuration restored.

## K01–K119 · start vid 3b5f2ae
Se k-register.md. K78 reproducerades med Node 22.16.0 och npm 10.9.2.
Vitest hittade inga egna testfall i Nodes releasefil. npm test kör nu båda
Node-sviterna (10 godkända fall) följt av Vitest. CI kör samma kommando.
Följ upp hela körningen och fyra GitHub-jobb på aktuell revision före merge.
