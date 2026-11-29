# Next actions

1. Local acceptance is complete: all34 grouped functional scenarios and8 inherited regressions pass; final277 calendar/semantic/contrast review passes. Preserve the exact261→277 unchanged-source inheritance, rather than claiming an unperformed full rerun.
2. All280 recovered titles are locally accepted against explicitly derived criteria. Preserve row-level evidence classes and the external PDF/provider and Resend boundaries when recording the delivery.
3. The application/schema source passed all four PR-CI jobs in46206581952. Subsequent PR31/main `179911bf3e491d2afd4ef787bbda08d3582fda8e` changes only verification/documentation; `uiux-pr31-integration.json` proves unchanged app/schema/build and4 focused regression passes. Publish its exact integrated tree and merge with an expected head. Collect the new PR-CI and final main-CI results; all four jobs on both must pass before production promotion.
4. The eight reviewed migrations are already applied in production. All126 canonical versions/names,8 stored SQL hashes and read-only schema/RLS/ACL/Storage checks PASS; see `uiux-release-database.json`. Do not reapply them.
5. Verify the exact READY production build, promote it, read back `www.faddebo.se`, `faddebo.se`, `fastighetsvard.vercel.app`, public smoke and an ordinary scheduled worker completion. Record actual delivery in the [PR20 release journal](https://github.com/heke99/fastighetsvard/pull/20) and [PR30](https://github.com/heke99/fastighetsvard/pull/30).


Completion, merge and production are already authorized. Resend DNS and external email remain deferred. Do not create another commit/CI cycle merely to copy the resulting commit's own SHA into a source file. Do not reapply the earlier operational O release or its already delivered migrations.

After this delivery, use the separate FAD register for any future FAD work. Superseded task instructions are preserved in `archive/uiux-pre-final-2026-11-28-next-actions.md`.
