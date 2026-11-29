# UI/UX production release recovery — 2026-11-29

## Recovered source and authorization

The user reaffirmed authorization for GitHub publication, merge, database
migrations and production. Resend DNS and actual external email remain paused.
The original workspace and accepted commit are available; no source recovery
blocker remains.

Original local `ddcde19be4d1083581259ee1f07cf728b1e9b63e` and published
`56cd37bce5f31ea37044189bcd10c9c67efb96e7` share Git tree
`a2c57c2519889a935d5463bec6120873754130ca`. Published PR30 head
`871cc577fabd0141defb9897f9f24ca1f22b4037` shares tree
`58f5d5e9b6c59faec8bfffa7915b7a77a3e4ea39` with recovered local `8a0b00c`.
All four jobs in [PR CI46207782368](https://github.com/heke99/fastighetsvard/actions/runs/46207782368)
passed; public/authenticated E2E steps executed successfully.

## Concurrent main integration

Main advanced to `340738f68138b73d6d0bde95d1e15be9a94d4799` through PR32.
Its only changes are an authenticated invoice API acceptance scenario and
the separate FAD evidence register. The merge conflict was confined to the
owner fixture and the admin heading in `scripts/e2e-auth.mjs`.

The resolution preserves PR32's `{ cookies, email }` fixture return and
destructuring while keeping the accepted UI's `Översikt` heading. It retains
all PR31 parallel signing-quota checks and PR32's original-invoice/credit
reference checks. Both service origins still reject non-loopback destinations.
No application, migration, dependency or renderer changes are introduced.
`uiux-pr32-integration-review.json` records the independent source/hash review.

Node22.16.0 syntax check and `git diff --check` pass. The focused existing
invoice repository test for credit origin and foreign-reference isolation
passes. The final combined auth/quota/invoice runtime acceptance is delegated
to the updated PR and final main CI, each against a fresh disposable database.
This source checkpoint does not pre-claim their outcomes.

## Live database verification

Fresh read-only production verification at approximately 00:56 UTC / 01:56
Stockholm confirms the correct project `dmigdfbvudzexvdnbvrj`, all 126
canonical migration version/name pairs and all 8 stored UI/UX SQL hashes.
The existing schema/ACL/RLS/Storage verifier returns
`uiux_read_only_production_checks_ok`. See
`uiux-resume-database-verification.json` for the receipt and verifier hash.
No production data, migrations, DNS or email configuration were changed
during recovery. **Do not reapply the eight completed migrations.**

## Exact next gate and final journal

Publish this reviewed merge tree to the existing PR30 branch with an
expected-head guard. Require `verify`, `database`, `security` and `e2e` on
the updated PR head, merge with an expected head, and require the same four
jobs on the exact final main commit. Then verify its READY production build,
promote it, read back all three intended aliases, perform public/negative
HTTP smoke, and observe an ordinary scheduled worker completion.

The actual final CI, merge, deployment, alias and worker receipts belong in
[PR30](https://github.com/heke99/fastighetsvard/pull/30) and the
[PR20 release journal](https://github.com/heke99/fastighetsvard/pull/20).
Do not start another commit/CI cycle merely to copy a resulting commit's
own SHA into source. Production fixtures and manually running the production
worker are outside this verification plan.

The 280 matrix rows remain locally accepted derived criteria with the same
explicit grouped/inherited evidence classes. No claim of 280 independent E2E tests,
physical device claim or external invoice PDF transport claim is added.
