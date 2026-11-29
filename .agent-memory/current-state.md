# Current state — original UI/UX completion

## Active delivery

The user authorized finishing all original UI/UX findings, merging and production. Resend DNS and actual external email remain explicitly deferred. CI starts after consolidated local acceptance. The canonical project is `heke99/fastighetsvard`; production is https://www.faddebo.se/.

The **280 recovered original short titles** are tracked individually in `uiux-completion-matrix.json`. Detailed original criteria were unavailable; the row acceptance is explicitly derived from each title and canonical domain rules. This is separate from the already delivered operational O release and from the FAD001–252 register.

Branch `completion/uiux-final-20261128` integrates original main `42d47e49c4fda4ad676d66bebb3aa9a31bd08b1f`, PR27 and PR28/main `4e4e9cae4e93f62bd9474452c2861cde63921d50`. Integration commit is `1df1bccec2150197fd55cb4beba37e0caa06980a`. Preserve concurrent main changes.

## Executed local acceptance

- **809 tests in107 files PASS**, TypeScript and all static gates PASS. Canonical chain:126 migrations;47 SQL suites PASS from a fresh database;11 genuine concurrency scenarios PASS.
- Build261 (`XMM1wM9PbOHsIvK4TvGrh`): all **34 grouped functional scenarios plus8 inherited regressions accepted**, including targeted fixture-only reruns. No browser JavaScript errors.
- The82 role/routes audit covered seven widths and200% root text. Its sole remaining true defect was narrow mobile calendar day links. That calendar correction and three semantic navigation/group labels are the only application changes after261.
- Final build277 (`yLF6IgLUin5vo6TEfqSBy`) and emitted-renderer guard PASS. Calendar281 and all five affected role/routes in282 PASS at seven widths/200% text. All142 contrast nodes and149 semantic-label incomplete nodes are resolved through measurements, shared-source fixes and visual/paint review. **All280 original UI/UX titles are locally accepted for this production delivery.**
- The minimal reviewed upstream React ping recovery backport is pinned by ten full source hashes, cache identity,57 regression tests and an actual emitted-function behavior guard. See `next-react-ping-backport.md`.

Read `uiux-final-completion.md`, the canonical matrix and the four `uiux-final-{root,admin,resident,runtime}` evidence reports. Exact source/build provenance and coverage classes must remain explicit:280 titles do not imply280 individual end-to-end tests.

## Hosted release

The pre-release baseline was PR28/main `4e4e9cae4e93f62bd9474452c2861cde63921d50` with118 migrations. This branch adds eight forward migrations to the exact126-version/name set. Actual current hosted release facts belong in the [canonical PR20 journal](https://github.com/heke99/fastighetsvard/pull/20) and the new delivery PR after actual CI/deployment verification.

## Exact resume point

Local acceptance is complete. Confirm owner reports are reconciled into the280-row matrix; commit and scan the final Git range; push once; verify all four PR CI jobs; apply the eight exact reviewed migrations and read back hashes/ACL/RLS; merge with expected head; verify main CI and the exact READY deployment, three production aliases, public smoke and ordinary worker completion. Never exercise customer data or manually execute the production queue for acceptance.

PR27/28's separate FAD progress is retained in `fad-status-001-252.md`. Earlier active-state text is preserved in `archive/uiux-pre-final-2026-11-28-current-state.md`; it is historical, not a second task list.
