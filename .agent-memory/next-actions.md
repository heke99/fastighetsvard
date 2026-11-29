# Next actions

## Active email delivery

1. Follow `email-rollout-20261129.md` and the release PR for the exact tested
   head, CI, the single new portal-mail migration and production deployment.
   Preserve the 126 earlier canonical migrations; do not reapply them.
2. Complete hosted Supabase Auth template installation only in project
   `dmigdfbvudzexvdnbvrj`, using the prepared sync command or authenticated
   Dashboard. Preserve secure email change, confirmation policy and redirects.
   Sender: `FaddeBo <info@faddebo.se>`; SMTP username: `resend`.
3. Resolve the observed Resend domain verification failure before enabling
   `PORTAL_EMAIL_ENABLED`. Do not claim inbox delivery until a selected test
   recipient has received a real message. Existing mailboxes and forwarding
   are not created by Resend domain registration.

## Historical UI/UX release instructions

The following list belongs to the preceding UI/UX task. Consult that task's
release journal before acting; it is not the active email checklist.

1. Local acceptance is complete: all34 grouped functional scenarios and8 inherited regressions pass; final277 calendar/semantic/contrast review passes. Preserve the exact261→277 unchanged-source inheritance, rather than claiming an unperformed full rerun.
2. All280 recovered titles are locally accepted against explicitly derived criteria. Preserve row-level evidence classes and the external PDF/provider and Resend boundaries when recording the delivery.
3. PR CI46207782368 passed all four jobs for `871cc577fabd0141defb9897f9f24ca1f22b4037`. Subsequent PR32/main `340738f68138b73d6d0bde95d1e15be9a94d4799` changes only verification/documentation. Its test conflict is resolved by preserving both cookie/email fixture handling and the accepted UI heading `Översikt`; application/schema/dependencies are unchanged. Publish the integrated tree with an expected-head guard. Require all four updated PR-CI and final main-CI jobs before production promotion. Exact recovery and current proof are recorded in `uiux-resume-release-20261129.md`.
4. The eight reviewed migrations are already applied in production. All126 canonical versions/names,8 stored SQL hashes and read-only schema/RLS/ACL/Storage checks PASS; see `uiux-release-database.json`. Do not reapply them.
5. Verify the exact READY production build, promote it, read back `www.faddebo.se`, `faddebo.se`, `fastighetsvard.vercel.app`, public smoke and an ordinary scheduled worker completion. Record actual delivery in the [PR20 release journal](https://github.com/heke99/fastighetsvard/pull/20) and [PR30](https://github.com/heke99/fastighetsvard/pull/30).


Completion, merge and production are already authorized. Resend DNS and external email remain deferred. Do not create another commit/CI cycle merely to copy the resulting commit's own SHA into a source file. Do not reapply the earlier operational O release or its already delivered migrations.

After this delivery, use the separate FAD register for any future FAD work. Superseded task instructions are preserved in `archive/uiux-pre-final-2026-11-28-next-actions.md`.
