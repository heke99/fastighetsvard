# FAD media and portal details — 2026-11-30

Baseline: main `104127b997b18e5a54dcd7a3ec331b2acfe84e6d` (PR52).
All four main CI jobs passed in run 46419795492. Its exact production build
`dpl_6GSYdFUX1aUHEaBcvaN2myW3gXyq` was promoted and both production domains
read back the same revision. Fifteen anonymous HTTP checks passed (public
pages, login redirects, authenticated API denial). This is baseline evidence,
not a release claim for the new changes below.

## Implemented

- Related invoice lines, payment allocations, bounded payment-ID batches,
  credit notes, invoice events, maintenance comments, events and documents
  use complete scoped keyset reads. Presentation ordering is restored with
  stable ID ties. A later-page failure rejects incomplete detail output.
- FAD-150: six responsive widths use the same live authorization route as
  the original. Each request rechecks publication or staff property scope.
  Variants have no HTTP cache; a bounded private process cache only avoids
  repeating authorized Storage reads and resizing. Concurrent requests for
  one variant share work. Image input, pixels, processing time, work queue
  and cache memory are bounded. Original downloads remain available.
- FAD-189: a previous UnitMedia row is acknowledged only after its exact
  scoped target is downloaded and checked. If a retry stage remains, bytes
  must match it. Missing or changed targets retain retry state. Permanent
  uploads register durable cleanup before writing bytes. Adoption locks and
  removes that queue row atomically; cleanup refuses referenced UnitMedia.
  A known rollback leaves recoverable cleanup work, never a direct delete.

## Executed local evidence

Node 22.16.0 / npm 10.9.2. Eleven portal history/detail tests passed, including
1,201 invoice/payment relations and 1,005 maintenance events under a 37-row
server cap, ownership denial and a later-page failure. Thirty-seven focused
detail/media tests passed after the media changes, including real Sharp
decoding, correct mobile dimensions, reduced bytes, 20 coalesced requests,
cached-image denial after unpublishing, missing permanent files and retained
failed stages. These unit tests use explicit database/Storage doubles.

The new forward migration `20261130133553_listing_media_recovery.sql` and
`verify_listing_media_recovery.sql` still require the isolated PostgreSQL CI
gate, followed by reviewed forward rollout and exact production deployment.
Browser/transport performance evidence and full original per-ID closure are
recorded separately when executed. Do not infer full FAD-148 or FAD-185
closure from these additional detail regressions: their original criteria
refer to list access and operational parent relations respectively.

Sharp limits and resizing behavior were checked against the primary
documentation: https://sharp.pixelplumbing.com/api-constructor/ and
https://sharp.pixelplumbing.com/api-resize/ . No production data was changed.

## Combined checkpoint and first CI (2026-11-30)

The integrated batch passed119unit files/1005tests, lint/grants, typecheck and static concurrency checks. Next production compilation and emitted renderer verification passed. The local unchanged Wikimedia photo prehook could not fetch its external files; full prebuild/build did pass in PR53 CI. Signing page NFT contains all four parser files, and an isolated copy of only those traced files parsed a real one-page fixture with the exact restricted Node22flags.

PR53 first head `21c6f1b1d0fa6e09cb638f76d4b16a10803d3aba`, CI46432681155: verify and security passed. Database reached signing acceptance and stopped because the newer Storage SQL deletion protection rejects before the application guard with a different exact error. The test now accepts that precise lower-layer refusal and asserts the object remains unchanged; Storage API immutability still requires E2E. Independent SQL suites now all run and retain an overall failure result. No new production migration applied yet.
