# Next actions

1. Local acceptance is complete: all34 grouped functional scenarios and8 inherited regressions pass; final277 calendar/semantic/contrast review passes. Preserve the exact261→277 unchanged-source inheritance, rather than claiming an unperformed full rerun.
2. All280 recovered titles are locally accepted against explicitly derived criteria. Preserve row-level evidence classes and the external PDF/provider and Resend boundaries when recording the delivery.
3. PR30 contains the original accepted source. PR29/main `a5077cd6eea18f7351e253f87a14e85415069e21` is integrated locally and passes811 tests/108 files, lint, typecheck and a fresh build; see `uiux-release-integration.json`. Scan and publish this exact integrated tree with an expected-head update, then verify the four PR CI jobs (`verify`, `database`, `e2e`, `security`).
4. Apply the eight reviewed forward migrations only after PR CI is green. Verify stored SQL hashes, canonical versions/names, schema/RLS/grants and security-advisor delta without real customer writes.
5. Merge using the expected PR head; verify all four main CI jobs, exact READY deployment, `www.faddebo.se`, `faddebo.se`, `fastighetsvard.vercel.app`, public smoke and an ordinary scheduled worker completion. Record actual delivery in the [PR20 release journal](https://github.com/heke99/fastighetsvard/pull/20) and the new PR.

Completion, merge and production are already authorized. Resend DNS and external email remain deferred. Do not create another commit/CI cycle merely to copy the resulting commit's own SHA into a source file. Do not reapply the earlier operational O release or its already delivered migrations.

After this delivery, use the separate FAD register for any future FAD work. Superseded task instructions are preserved in `archive/uiux-pre-final-2026-11-28-next-actions.md`.
