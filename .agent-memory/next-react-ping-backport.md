# Next 15.5.29 — synchronous React ping backport

2026-12-01 extension: the same guarded installer/manifest now also applies the
separate merged hydration replay correction c18662405. Original, ping-only
and combined full-file identities are recorded. The emitted-build guard
verifies both behaviors. Read next-react-hydration-replay-20261201.md for the
current release blocker and evidence; the ping-only history below is retained.

Status: VERIFIED LOCALLY on production build XMM1wM9PbOHsIvK4TvGrh.
Hosted release acceptance remains the release owner's separate gate.
Updated 2026-11-28 UTC during the original UI/UX completion.

## Observed failure and primary source

The final local browser candidate received a complete successful Flight
response while a same-route filter/navigation stayed on its old content.
Runtime/root probes observed pending/suspended transition lanes with no
remaining pinged lane, matching the state described in
[React issue 37830](https://github.com/react/react/issues/37830).
Local diagnostic receipts are `../runtime/uiux-http-stream-diagnosis.json`
and `../runtime/uiux-root-navigation-probe.json`. HTTP/database success alone
did not establish that the user saw the new state. Runtime job242 is the
negative browser control for the old report-filter behavior. Acceptance
requires its actual report UI to update after filtering on the new build,
including the canonical URL, visible period and data, without another click.

The actual source fix was read in the merged
[React commit c0d218f0f3e02ed581f74096e56baa947213135d](https://github.com/react/react/commit/c0d218f0f3e02ed581f74096e56baa947213135d),
from [React PR36134](https://github.com/react/react/pull/36134), merged
2026-03-24. It adds `workInProgressRootPingedLanes = mergeLanes(...)` to the
render-context branch of `pingSuspendedRoot`. The renderer cannot restart
the current stack there; recording those lanes prevents the later
`markRootSuspended` call from removing the only retry.

[Next PR100770](https://github.com/vercel/next.js/pull/100770) independently
describes backporting this correction to the old bundled React. That PR was
**open**, not an accepted upstream release, when inspected. It supplies
context only; this implementation follows the already merged React change.

## Exact scope and installation contract

`scripts/patch-next-react-ping.mjs` changes only the missing branch, compiled
as `workInProgressRootPingedLanes |= pingedLanes`. It preserves all other
bundle content, license notices, exports, version strings and dependencies.
It does not add navigation timers, background refreshes or synthetic state
updates. No major dependency version is changed.

`scripts/next-react-ping-manifest.json` records the original and resulting
full-file SHA256 values for all ten affected CJS bundles:

- Normal ReactDOM: client development/production and profiling
  development/profiling.
- Experimental ReactDOM: the same four plus unstable_testing
  development/production.

The installer requires exact Next **15.5.29**, the expected ReactDOM package
names, pinned React peer and Scheduler dependency versions, and the actual
development/production React runtime versions in both channels. Normal
runtime is `19.2.0-canary-0bdb9206-20250818`; experimental runtime is
`19.2.0-experimental-0bdb9206-20250818` (its package peer notation remains
`0.0.0-experimental-0bdb9206-20250818`). This distinction is deliberate and
does not alter React's exact React/ReactDOM runtime-version matching.

All ten input files and all prospective output hashes are validated before
the first write. Any unknown version, missing file or unexpected full hash
fails the installation. An already patched file is accepted only with its
known resulting hash, so a second run writes nothing. An interrupted
installation containing only known before/after files can be completed by
the next run; the build check refuses any remaining unpatched file.

`postinstall` applies the patch. `build` runs its read-only `--check` before
Next and the emitted-artifact check after Next; `vercel-build` delegates to
`build`. The package lock changes only the
root `hasInstallScript: true` flag. Dependency versions, resolved artifacts
and integrity values are unchanged. An install with lifecycle scripts
disabled fails the build until the explicit postinstall command succeeds.

## Restored webpack cache and emitted artifact

Runtime job256 found that candidate3 (`vCdoHy8IjnywHaTOTkXOX`) still emitted
the old App Router renderer in `4bd1b696-f785427dddbba9fb.js`, despite all
ten installed sources having the verified patched hashes. Webpack's managed
node_modules cache reused the previous compiled module at the unchanged
dependency version. That candidate is a retained negative result.

`next.config.ts` now appends a deterministic SHA256 of the reviewed manifest
to the existing webpack filesystem `cache.version`. The existing Next cache
identity, directory, name and options are preserved. Subsequent builds with
the same correction can reuse their cache; no unconditional cache deletion
is added. Webpack documents this explicit invalidation boundary in
[cache.version](https://webpack.js.org/configuration/cache/#cacheversion).
The integration uses Next's documented
[webpack callback](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/webpack)
without changing aliases, loaders, CSP, image configuration or domain code.

`scripts/verify-next-react-ping-build.mjs` reads the completed BUILD_ID and
explicit JavaScript paths from `app-build-manifest.json`. It parses the
actual emitted renderer with Next's bundled Acorn, identifies the ping
function by its root properties and lane expressions, and executes that
function in a restricted VM for synchronous, asynchronous and urgent
contexts. This permits the real SWC minifier to rename variables or fold
the ternary while still proving the required behavior. It rejects old
behavior, unknown runtime versions/shapes, missing renderers and escaped
paths. Every discovered App Router renderer must pass, so a correct chunk
cannot conceal another stale one. The existing Pages Router framework
chunk contains the separate npm ReactDOM version and is outside this
explicit App Router acceptance scope.

The new guard was run against the actual candidate3 artifacts and correctly
exited 1 for the failed synchronous recovery. It is part of the canonical
`build` command, so a stale artifact cannot be promoted merely because
postinstall passed. The required clean-build and positive report/filter
browser follow-up is recorded below.

## Executed verification

**57 tests PASS across two files**, last rerun 2026-11-28 23:24 UTC:
47 in `tests/next-react-ping-patch.test.ts` and 10 in
`tests/next-react-ping-build.test.ts`. `tsc --noEmit --incremental false` and
`git diff --check` also passed on this source.
The tests use the actual installed normal/experimental Flight decoder and
the actual compiled renderer functions: `attachPingListener`,
`pingSuspendedRoot`, `markRootSuspended`, `getNextLanes` and
`getHighestPriorityLanes`. No alternative lane-selection implementation
substitutes for React's code.

The deterministic stream initially creates a pending referenced chunk,
then delivers its model before React subscribes. Its real `then` changes
`resolved_model` to fulfilled synchronously during render. For **each of
the ten bundles**, the original renderer has no next lane after suspension;
the patched renderer retains the retry without another application update.
Both suspended-with-delay and throttled-retry branches are covered.
Asynchronous resolution outside render still restarts the stack, and urgent
lane progress remains unchanged, in both original and patched controls.

Seven integrity tests cover exact output hashes, no-write idempotence,
unpatched-build rejection, preflight rejection of an unknown last file
without modifying earlier files, Next-version rejection, React peer/runtime
mismatch, safe completion of a known partial installation, and the actual
installed package/build/lock wiring. The local postinstall invocation changed
ten files. A subsequent `--check` and second apply both verified ten files
and reported zero writes.

Ten additional tests prove cache-version preservation and no-op repeat
handling, unchanged disabled/memory cache choices, actual SWC-minified
normal/experimental positive and negative artifacts, mixed stale/current
rejection, missing or unrecognized renderer rejection, and manifest-only
path handling. These tests minify only the isolated actual renderer
function; they do not run a Next application build.

The consolidated browser acceptance must be recorded by the release owner.
No build, service restart, CI, external email or production
operation was performed by the patch author. The supplied regression is a
deterministic renderer-boundary check; it is not a claim that full navigation
was established by unit tests alone.

## Positive clean-build/browser verification

After the source/cache corrections, the actual emitted-artifact guard was
run against **XMM1wM9PbOHsIvK4TvGrh** and exited 0: its App Router renderer
passed synchronous, asynchronous and urgent recovery. Runtime job265 then
passed the actual `runtime-reports-period-filter-drilldown-and-csv` case:
visible filtered periods and results agreed with database totals and CSV.
`root-query-filter-soft-navigation-scroll-and-history` also passed with no
new document, retained scroll and working browser Back. Previously stalled
demo-integration feedback and admin audit-filter navigation passed too.
The run recorded zero browser JavaScript errors. Evidence:
`../runtime/uiux-final-functional.json`, with a build identity and loaded
harness hash on each scenario. This is the required positive follow-up to
job242 and the rejected cached candidate3; the separate all-findings and
hosted release verdict is not inferred from this fix alone.

## Removal condition and upgrade procedure

Remove this patch, manifest, cache stamp and lifecycle/build guards only
when an explicitly
reviewed Next release bundles the merged fix in every corresponding
renderer channel. Recheck the upstream source and installed bundles; do not
merely extend a version allowlist or recalculate hashes for unfamiliar code.
Keep the real synchronous Flight regression, adapting its fixture to the
reviewed release, and rerun affected filter/navigation/action browser cases.
Only after those checks pass should the temporary dependency patch be
removed. An unrelated app-state update that happens to unstick navigation
does not count as recovery evidence.
