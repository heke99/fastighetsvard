# FAD stage 13 — 2026-12-01

Base: merged PR #67, 544048122338583074f66e40482dfd140e3d9a6b. Actual follow-up changes, not a blanket claim of closure.

- FAD-236: exact submission receipt, valid saved identity and owned, non-draft, timestamped success banner. Tests for malformed/mismatched receipts.
- FAD-160: ambiguous duplicate and empty recovery fragments fail closed. External mail acceptance remains deferred.
- FAD-217: scoped preparation key, explicit reconciliation and exact null completion acknowledgement. No deletion of production records by this change or its tests; full retention policy/acceptance remains separate.
- FAD-006/115: consistent usable photo selection across card, detail and catalog; explicit eager/lazy regression. Actual property photography and hosted performance remain separate.
- FAD-051: smoke checks for the three intended rental/commercial catalogs. Preserve the deliberate rental-only policy from migration 20261130092813; do not reopen disabled sale/parking routes.
- FAD-247: reject embedded files even in otherwise readable PDF; static synthetic test.
- FAD-248: reject malformed manifest hash, read errors and duplicate source identities before copying. Existing immutable byte verification retained.

- FAD-143: protected and unresolvable nested person references are masked in generic audit snapshots; targeted relation tests. Broader role/relationship acceptance remains separate.
- FAD-154: validate resumable import job identity, status, counters, ordered row receipts and status totals before acknowledging durable progress; tests for inconsistent results and cancelled jobs.
- FAD-147: extend the real local browser media test to exercise next/previous navigation and exact original-file links on mobile and desktop. Not full cross-role E2E coverage.

No new migration, no DNS change. Run all four CI gates on exact head and merged main before promoting. FAD-146, 196, 220 and 237 remain pending; do not mark any broader acceptance as passed from this work alone.

First CI run: 1227 passed, 3 failed. Corrected two pre-existing synthetic image fixtures to provide canonical id/URL fields and account for PDF.js Map-based attachment results. Re-run all gates; do not infer acceptance from the patch alone.

Independent review reproduced a remaining FAD-247 bypass on exact Node 22.16.0 and PDF.js 6.5.438: a readable PDF with a page FileAttachment annotation, without the catalog EmbeddedFiles name tree, was accepted. Both visible and hidden variants failed the new rejection tests before the fix. The bounded parser now inspects every page's annotations with intent `any` and rejects FileAttachment before archive or attestation. All 28 signing source/package tests passed after this fix. Exact-head and merged-main hosted gates still need their own results; this focused result does not close broader acceptance.
