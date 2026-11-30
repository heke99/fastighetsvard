# Active FAD next actions — 2026-11-30

Current: PR65 live, 139 canonical migrations already applied. For the eleventh batch see `fad-eleventh-batch-15-2026-11-30.md`. Require all four CI gates, expected-head merge, exact main CI, READY deployment and alias readback; no new migrations for this batch. FAD001 and external email/DNS remain deferred. Historical plan follows.

1. Integrate the completion batch and246 follow-up, run lint/types/unit/build, inspect signing parser tracing, then exact-head CI including real SQL/Auth/Storage/browser acceptance.
2. After all required gates pass, apply only reviewed pending forward migrations, merge with expected head, require final main CI and matching READY production build, promote and read back domains. Delivery is already authorized.
3. Continue actual remaining original acceptance gaps:196 planned internal transfer,157 measured RLS/query performance,173 portal overview,066 atomic webhook replay,143 noncustomer protected review paths and238 trusted application validation. Record precise per-ID evidence, not blanket closure from CI.
4. FAD146 requires GitHub repository administration/sign-in; preserve the prepared concrete branch-protection work. FAD001 and external email/DNS remain deferred.

## Historical next actions

# Next actions

## Active email delivery

1. Use `email-rollout-20261129.md` and PR33 as the completed release record.
   The email merge is in production and all 128 canonical migration versions
   match the recorded inventory. The portal-mail migration is already applied;
   do not replay it or earlier migrations.
2. Preserve the completed Hosted Auth configuration in `dmigdfbvudzexvdnbvrj`:
   13 templates, 7 enabled security notifications, confirmed sender
   `FaddeBo <info@faddebo.se>`, `https://www.faddebo.se` and the 8 documented
   redirects. Keep the existing Strato SMTP account/password, confirmation
   policy and secure email change. No additional Auth setup is pending.
3. The remaining integration step is the deferred Resend DNS verification.
   When that work resumes, verify all four records and the application API
   connection before enabling `PORTAL_EMAIL_ENABLED`. Actual inbox delivery
   needs a separately selected test recipient for each provider. Resend domain
   registration does not create the incoming mailboxes or forwarding rules.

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
