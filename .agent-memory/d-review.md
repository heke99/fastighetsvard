# Media follow-up — flow D, local only

Builds on 9e9e2e3. No staging, production mutations, deploy or outbound calls.

- F40/F41 retain the saved draft operation across a replacement and track the open photo by ID, falling back to the remaining index before closing an empty gallery.
- F59/F60 preserve the reviewed media order under the Unit lock. F61 computes SHA-256 after decoding, checks existing content before copying, and enforces per-unit/kind uniqueness under the same lock via the six-parameter append function. A race loser keeps its existing staging recovery intent. Legacy rows with no verified hash are not guessed or removed. Inventory and backfill them separately if present.
- F62/F63/F64/F65 test fresh public copies, rotation, transparency, metadata stripping, empty file handling, fallback and durable upload gates. Full-resolution processing still needs load testing.
- F66 reserves a maintenance recovery row before writing permanent bytes. Document adoption removes it in the document transaction. The maintenance staging worker checks due rows, claims by deadline, inspects all bucket references and only removes an unlinked file after a successful lookup. Uncertain responses retain the fence, confirmed removals leave a one-day tombstone. No historical cleanup is attempted.
- F67/F68/F75 replay committed photos through signed claims without issuing fresh upload grants for closed orders. Confirm phase changes after uncertain transfers. Previews distinguish equal filenames.
- F76 shows the actual cover with a publication acknowledgement bound to the reviewed media revision. A partial batch never silently reorders another editor’s work. A different cover requires a fresh acknowledgement.

Apply 20261221040000 to an isolated Supabase copy before deploying app code. Check role grants, PostgREST schema refresh, real parallel append and adoption races, service queue failure/retry, and actual storage.info responses. A listing already published can change via shared unit edits; review that impact with staff. If recovery is uncertain, pause the worker and keep pending rows until every reference is reconciled.

Local verification: targeted Vitest runs passed (168 across 12 files, then 73 across two overlapping files with the new first-file-fails regression). Isolated PGlite checks covered duplicate append and recovery adoption. Chromium fixtures exercised the gallery and retry paths. The final gallery run with added publication confirmation checks timed out on a form click during the build before reaching that new assertion. Recheck that flow separately.
PR 105 media integration. Use distinct PNGs for response loss, rollback and staging errors on the same unit. A separate two-ticket test uses identical bytes and verifies the retained object, row identity and absence of a second permanent copy.
PR 105 follow-up. Omit the browser default unnamed empty file before transport when editing metadata. Keep validation for intentionally selected empty files.
PR 105 publication journey verifies the preview against persisted order and fresh cover approval before each publish attempt, including republication.

## Repeat listing creation

The confirmed receipt offers “Skapa nästa annons” through a native GET only when no selected files are pending. It starts clean even on the same URL. Creation route inputs key the upload wrapper, switching units clears duplicate previews, and aborted unit searches cannot overwrite newer results. Same-unit media deduplication remains in force.

Local checks passed for npm run lint, 162 listing Vitest cases, script syntax and git diff --check. The isolated browser journey in scripts/e2e-operational-recovery.mjs now creates two units via UI, repeats three object searches, reuses a photo on the second unit and verifies a fresh same-URL restart. Run that journey against the disposable stack before treating it as verified.

## 2026-12-21 · Production draft verification

Three independent non-public units, six searches and three three-file uploads passed. Changed cover and order, removed a test file and uploaded it again. Each draft had three distinct positions and three corresponding storage objects. Existing listing and unit checksums were unchanged. The production preview rounded a small PNG to zero MB and showed plural for one upload. Added byte/kB display and singular receipts. Regression tests also cover listing access for every standard role before property scoping. Verify cleanup and deployment in the PR journal.

CI 50794007416 observed an unavailable occupancy summary after the direct occupancy check passed. Retry a transient read once with identical arguments, never retry denied access, and record sanitized status and attempt. The original response had no usable database code.

Local browser CI now exercises the 13 standard role workspaces and listing navigation using a disposable account.
