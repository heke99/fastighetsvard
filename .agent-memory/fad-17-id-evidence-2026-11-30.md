# FAD 17-ID evidence and correction batch — 2026-11-30

Baseline: main 104127b997b18e5a54dcd7a3ec331b2acfe84e6d, CI 46419795492 passed all four jobs. PR #54 merged as 358f709. PR #53 and #55 are not released. This batch deliberately records pending tests without claiming their success.

| ID | Evidence / remaining |
|---|---|
| FAD-137 | PR #51 verify_contract_signing_source.sql: preserves signatures, releases reservation and restores public catalog, retains manual BLOCKED. Main CI 46419795492 green. |
| FAD-143 | PR #52 customer review and merged PR #54 direct audit snapshots; PR #55 work-order relations pending. Other free-text/linked entity disclosures still require review. |
| FAD-148 | Portal history pagination and admin relation tests green on main; PR #53 adds 1,201-row details. Original >201 admin workflow acceptance remains. |
| FAD-150 | PR #53 bounded WebP variants, authorization on cached reads, mobile/desktop acceptance. SQL/unit green on prior head; browser release pending. |
| FAD-151 | Existing property-photo queue, atomic adoption and fencing; verify_listing_editor_and_order.sql and verify_listing_media_cleanup_claims.sql green on main CI 46419795492. PR #55 adds whole-property deletion acceptance; actual Storage path remains separately checked. |
| FAD-154 | PR #53 durable 50-row import batches and 500-row interrupted replay test; database passed on prior head. Merge/release pending. |
| FAD-155 | PR #51 permissions.test.ts and verify_system_role_identity.sql: wildcard denial, delegation bounds, allowed role; main CI 46419795492 green. |
| FAD-162 | Existing shared favorite events on main; this PR replaces them with per-listing coordinator, including late subscribers and failed operations; browser acceptance pending. |
| FAD-163 | Main public-catalog detail retains all viewings; this PR adds 12-viewing regression incl sixth. Actual booking of sixth pending. |
| FAD-171 | ux-maintenance-portal-recovery.test.ts verifies exact request/owner, retry slot, byte hash, no duplicate case/document, response loss; main CI 46419795492 green. Browser acceptance separate. |
| FAD-172 | Swedish labels already implemented; this PR formats amounts in kr and areas in m² and tests active filters/sort. Mobile acceptance pending. |
| FAD-177 | NotesPanel rendered outside update gate on main; listing-notes-access.test.ts checks read/write variants; main CI 46419795492 green. Full user journey remains separate. |
| FAD-189 | Main listing-media-finalization.test.ts preserves uncertain committed object. PR #53 adds file readback and durable adoption/cleanup; release pending. |
| FAD-201 | PR #53 real HTTP API workload 1/5/20 clients passed in E2E 46453320581; same-key 100 requests one actual update, strict quota and revocation. Full release pending. |
| FAD-221 | ux-public-completion.test.tsx and public-listing-ui.test.ts: active filter visibility, category filtering, sort and pagination; main CI 46419795492 green. Full original saved-search browser round trip separate. |
| FAD-226 | ux-dashboard-drilldown.test.ts checks exact contract, move-out, webhook and sync filter populations before paging; main CI 46419795492 green. All metric browser comparisons remain separate. |
| FAD-234 | saved-search.test.ts canonical reordered criteria use same conflict key and explicit 201/200; main CI 46419795492 green. This PR adds numeric normalization test; parallel tabs still require browser acceptance. |

No production data was changed. New tests are pending this PR CI. The original source reports are not copied into the public repository. V means targeted verification, not full acceptance.
