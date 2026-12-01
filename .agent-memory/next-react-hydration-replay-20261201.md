# React hydration replay — 2026-12-01

## Release blocker and bounded diagnosis

PR69's exact head e96e6459cc4bab77867d4b2f8d02059e385bd434 passed all four
release jobs in46540935505. Its final merge bdca7b375013d033f2d279e2fd225bf1e82956c3
passed verify,57 database suites and security in46542674451, but E2E job
142286577415 reported React418 with args[]=HTML during the import resume phase.
The saved offset recovered from50 to100 and the500-row import completed, but
the retained zero-browser-error assertion correctly failed. The later occupancy
and transfer journeys were not reached in that main run. The staged deployment
was not promoted; PR68 remains live at this source checkpoint.

The old stage label covered both navigation and subsequent batches, and the
log retained no component stack. It cannot alone identify the affected host
fiber. ImportInteractive already mounts its forms after a stable initial shell.
The import log's date is formatted in a Server Component, so a client timezone
fix was not justified. The installed renderer did, however, lack the exact
upstream correction for this intermittent HTML mismatch mechanism.

Primary source: merged React commit
[c18662405cc436646411647f8a8965c1c0594c3c](https://github.com/react/react/commit/c18662405cc436646411647f8a8965c1c0594c3c),
from[PR35494](https://github.com/react/react/pull/35494), and the reproducer in
[issue37584](https://github.com/react/react/issues/37584). The correction restores
the hydration cursor before replaying a HostComponent that suspended and then
resolved within a scheduler yield. The previously installed ping correction
c0d218f addresses a different condition and remains intact.

## Implementation and integrity boundary

The existing unified installer now accepts three exact full-file identities:
upstream original, previously reviewed ping-only and combined. It adds the
merged helper including its matching-parent guard, insertion recovery and
missing-node handling, and calls it only in tag5 replay. No unreviewed
HostHoistable/tag26 or HostSingleton/tag27 expansion is introduced. All ten
bundles are preflighted before any write; an unknown hash still fails closed.
Versions, licenses, dependencies and the existing ping behavior are unchanged.

The changed manifest automatically changes the existing webpack cache identity.
The postbuild verifier now finds the emitted replay branch and executes its
actual cursor helper for matching hydration, insertion, different-parent and
missing-node cases. It verifies the tag5 call wiring and rejects a stale
ping-only renderer, including one with an unused helper. This supplements the
existing actual emitted ping checks; source hashes alone are insufficient.

Import E2E retains every original contract/audit/source-purge assertion and
zero-error requirement. It now distinguishes document load from batch progress,
records error stacks/document numbers/timestamps and repeats the durable-offset
reload with a warm JavaScript cache before processing another batch.

The local npm run ci script also exposed two stale static checks, previously omitted
from hosted verify: staff role filtering now delegates to canAssignStaffRole,
and listing media uses listingMediaOfKind. The checks now follow those existing
canonical helpers; their behavior tests already exist. Hosted verify invokes
all three account/login/consistency scripts so they cannot silently drift again.

## Executed local evidence

- All1376 unit tests in139 files passed, including169 installer/ping/replay
  tests and14 emitted-build/cache tests. Typecheck, lint, email template checks,
  account/login/consistency checks, concurrency-static and whitespace passed.
- All ten installed renderers were updated; check and a repeat apply verified
  ten with zero writes. Unknown and partially written hashes remain rejected.
- The complete actual normal React/ReactDOM bundles, actual Fizz HTML and
  webpackbuilt browser bytes ran in jsdom26.1.0: in both development and
  production, the ping-only baseline failed20/20 replay loads and discarded
  the server DOM; combined failed0/20 and retained the original DOM. No-transition
  and late-resolution controls passed3/3 in each variant. Intentional real HTML
  mismatches remained detected3/3 in each variant. Total116 document loads,
  zero unexpected errors. This is full-renderer DOM evidence, not Chromium.
- Local Chromium was unavailable and its download returned network403.
  scripts/e2e-react-hydration.mjs uses only Next's bundled webpack and the
  existing Playwright dependency, creates hash-verified controls in temporary
  files and is wired into the existing Chromium-equipped CI job.
- The normal local npm build stopped before compilation because the unchanged
  external hero-photograph prebuild download failed. Hosted npm build must pass;
  a separate direct Next compilation is only diagnostic, not that full gate.
  That compilation passed as build _aOBtgwEjox1ot4VzvKMV and its actual emitted
  renderer passed both ping and hydration replay checks, including SWC's inlined
  helper shape. The two added artifact cases also verify that minification form.

Required verification: all four exact-head PR checks, including116 actual
Chromium renderer loads and the full import/occupancy/transfer application
journeys, then all four checks on the final merge and exact production promotion.
Later observed results belong in the PR release journal. Do not start another
source commit solely to record its own SHA.

## Database and administration resume point

Both completion migrations are already installed and verified:141/141 canonical
version/name entries, matching stored SQL hashes, zero eligible recovery cases
and no changed production business rows. This follow-up adds no migration.
The controlled PR68→PR67→PR68 application rollback drill is complete.
FAD146 still needs GitHub/Vercel administration login and actual enforcement
proof. FAD001, DNS changes and external email remain deferred.

Remove this temporary backport only after a reviewed Next release contains
both merged fixes in every relevant bundle. Retain the negative/positive
renderer controls and application reload/filter acceptance through that change.
