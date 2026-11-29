# Current state — original UI/UX completion

## Active delivery

The user authorized finishing all original UI/UX findings, merging and production. Resend DNS and actual external email remain explicitly deferred. CI starts after consolidated local acceptance. The canonical project is `heke99/fastighetsvard`; production is https://www.faddebo.se/.

The **280 recovered original short titles** are tracked individually in `uiux-completion-matrix.json`. Detailed original criteria were unavailable; the row acceptance is explicitly derived from each title and canonical domain rules. This is separate from the already delivered operational O release and from the FAD001–252 register.

Branch `completion/uiux-final-20261128` integrates original main `42d47e49c4fda4ad676d66bebb3aa9a31bd08b1f`, PR27, PR28, PR29, PR31 and PR32/main `340738f68138b73d6d0bde95d1e15be9a94d4799`. The original accepted UI/UX tree was published with identical Git tree as `56cd37bce5f31ea37044189bcd10c9c67efb96e7` in [PR30](https://github.com/heke99/fastighetsvard/pull/30). PR29 adds scoped keyset pagination before direct webhook delivery insertion, plus two regression tests. It changes no UI or migration. Preserve concurrent main changes.

## Executed local acceptance

- **809 tests in107 files PASS**, TypeScript and all static gates PASS. Canonical chain:126 migrations;47 SQL suites PASS from a fresh database;11 genuine concurrency scenarios PASS.
- Build261 (`XMM1wM9PbOHsIvK4TvGrh`): all **34 grouped functional scenarios plus8 inherited regressions accepted**, including targeted fixture-only reruns. No browser JavaScript errors.
- The82 role/routes audit covered seven widths and200% root text. Its sole remaining true defect was narrow mobile calendar day links. That calendar correction and three semantic navigation/group labels are the only application changes after261.
- Final build277 (`yLF6IgLUin5vo6TEfqSBy`) and emitted-renderer guard PASS. Calendar281 and all five affected role/routes in282 PASS at seven widths/200% text. All142 contrast nodes and149 semantic-label incomplete nodes are resolved through measurements, shared-source fixes and visual/paint review. **All280 original UI/UX titles are locally accepted for this production delivery.**
- The minimal reviewed upstream React ping recovery backport is pinned by ten full source hashes, cache identity,57 regression tests and an actual emitted-function behavior guard. See `next-react-ping-backport.md`.

The PR29-integrated source also passes **811 tests in108 files**, lint, typecheck and production build `25c_RkDf11kh2K4WC-GY8`. All399 app,187 gate and127 schema inputs remained unchanged during execution. The emitted renderer is byte-equal to final277 and passes all three recovery checks. `uiux-release-integration.json` records the exact new source hashes and the explicit unchanged-UI evidence inheritance.

Read `uiux-final-completion.md`, the canonical matrix and the four `uiux-final-{root,admin,resident,runtime}` evidence reports. Exact source/build provenance and coverage classes must remain explicit:280 titles do not imply280 individual end-to-end tests.

## Hosted release

The pre-release baseline was PR28/main `4e4e9cae4e93f62bd9474452c2861cde63921d50` with118 migrations. Its READY deployment was `dpl_J7biZSWYkigZcf7gsjGTpZhZYxZN`; public home/listings returned200 and anonymous admin redirected to login. PR29's separate webhook change preserves the idempotent delivery insert and covers a one-row server cap and a later-page failure with zero writes.

This branch adds eight forward migrations to the exact126-version/name set. The production database update is already verified in `uiux-release-database.json`. Actual current application/deployment release facts belong in the [canonical PR20 journal](https://github.com/heke99/fastighetsvard/pull/20) and [PR30](https://github.com/heke99/fastighetsvard/pull/30) after actual CI/deployment verification.

## Exact resume point

The source/workspace access blocker is resolved. Original commit `ddcde19be4d1083581259ee1f07cf728b1e9b63e` and published `56cd37bce5f31ea37044189bcd10c9c67efb96e7` have identical Git tree `a2c57c2519889a935d5463bec6120873754130ca`. PR CI46207782368 passed all four jobs on `871cc577fabd0141defb9897f9f24ca1f22b4037`, whose tree matches the recovered local PR31 integration. Production read-only re-verification at 2026-11-29T00:56Z confirms all126 canonical migration version/name pairs,8 stored SQL hashes and schema/ACL/RLS/Storage checks. Do not reapply migrations. PR32/main `340738f68138b73d6d0bde95d1e15be9a94d4799` is now integrated: preserve its cookie/email return and authenticated invoice tests alongside the accepted UI heading `Översikt` and parallel signing-quota tests. Application, schema and dependencies remain unchanged. See `uiux-resume-release-20261129.md`. Publish the resolved tree with an expected-head guard, require all four updated PR and final main CI jobs, then verify the exact READY production build, all three aliases, public smoke and ordinary scheduled worker completion. Record actual hosted results in PR30 and the PR20 journal; do not create another source commit merely to copy its own SHA. Never exercise customer data or manually execute the production queue for acceptance.

PR27/28's separate FAD progress is retained in `fad-status-001-252.md`. Earlier active-state text is preserved in `archive/uiux-pre-final-2026-11-28-current-state.md`; it is historical, not a second task list.
