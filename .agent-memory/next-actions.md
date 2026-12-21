# Next actions — 2026-12-01

Local follow-up (2026-12-20) — see [flow remediation](flow-remediation-20261220.md) for branch-only changes, release limitations and next work.

1. PR #68 is live after all four main checks and alias/smoke readback. Do not
   repeat that release; its final main SHA is f36ec8aaf295ee46ac2946fed553098cec3dde53.
2. PR #69 is merged as bdca7b375013d033f2d279e2fd225bf1e82956c3 after all four
   PR jobs passed, but main E2E46542674451 failed React418 in import resume.
   Finish `fix/hydration-replay-20261201`, require the actual Chromium negative
   and positive renderer controls plus every existing application journey.
   Do not promote the rejected bdca candidate or weaken the zero-error check.
3. Both `20261130233154_internal_transfer_coordination` and
   `20261130233211_contract_occupancy_read_model` are already applied and read
   back.141/141 canonical version/name entries and stored SQL hashes match.
   No business fixture rows were added. Do not reapply either migration.
4. Merge with expected head, require all four jobs on the resulting main SHA,
   promote its exact READY deployment and verify aliases plus public smoke.
   Record actual outcomes in the completion PR release journal.
5. FAD-146 still needs administration login to activate/read back the prepared
   GitHub ruleset and Vercel required checks, then actual red merge/promotion
   blocking. The application rollback drill PR68→PR67→PR68 has passed.
   Both administration browser pages currently require login; the connectors
   cannot write these settings. Manual staging/checks do not enforce a server
   gate. Complete the authorized release before requesting the missing login.
6. Preserve FAD-001 pause and the user's DNS/external-email deferral. Broader
   original acceptance remains per finding; see the canonical status register.

Delivery is already authorized. Historical actions are preserved in
`archive/next-actions-before-completion-20261201.md` and must not restart old
releases, reapply their migrations or overwrite current Auth/SMTP settings.

## 2026-12-20 · A–G after local integration

Compare with current main and test the 13 migrations since 154a866 on an isolated Supabase copy. Verify auth, Storage, worker retries, mail delivery, debit totals and navigation with real test roles before release. Confirm F58 manual review for blocked rows. Audit legacy data separately. H and I remain outside this checkpoint.
