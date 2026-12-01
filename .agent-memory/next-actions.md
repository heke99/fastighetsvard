# Next actions — 2026-12-01

1. PR #68 is live after all four main checks and alias/smoke readback. Do not
   repeat that release; its final main SHA is f36ec8aaf295ee46ac2946fed553098cec3dde53.
2. Finish PR #69 on `fix/fad-thirteenth-completion-20261201` and
   require verify/database/security/e2e on the exact head. The existing CI
   discovers both new SQL suites and runs both new browser modules. Fix any
   actual failure; do not infer runtime success from authored tests.
3. After the completion gates pass, preflight and apply only canonical forward
   migrations `20261130233154_internal_transfer_coordination` and
   `20261130233211_contract_occupancy_read_model`. Inspect the aggregate pending
   transfer recovery count first. Compare stored SQL and canonical history,
   read back schema/RLS/grants and avoid all production fixture writes.
4. Merge with expected head, require all four jobs on the resulting main SHA,
   promote its exact READY deployment and verify aliases plus public smoke.
   Record actual outcomes in the completion PR release journal.
5. FAD-146 still needs repository administration to activate the prepared
   ruleset, then actual red merge/promotion blocking and a rollback drill.
   The connector has no such write capability. Do not replace access controls
   with an alternate credential or claim manual checks enforce protection.
6. Preserve FAD-001 pause and the user's DNS/external-email deferral. Broader
   original acceptance remains per finding; see the canonical status register.

Delivery is already authorized. Historical actions are preserved in
`archive/next-actions-before-completion-20261201.md` and must not restart old
releases, reapply their migrations or overwrite current Auth/SMTP settings.
