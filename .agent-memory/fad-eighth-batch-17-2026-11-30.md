# FAD follow-up batch 8 — 2026-11-30

17 additional independent IDs (15 implementation improvements and two focused source/domain regressions), distinct from PR62 and earlier batches. Tests await CI; no claim of full original acceptance.

| ID | Change or proof | Remaining |
|---|---|---|
| 011 | Explicit no automatic email or SMS; render existing saved search. | Provider alerts not enabled. |
| 079 | Own access protected at staff action and UI; other staff management retained. | Actual staff access browser. |
| 086 | Explicit privacy notice acknowledgement, not consent; no processing basis change. | Policy owner review. |
| 124 | Show preview length vs exact totals; avoid false empty message if count positive. | Real large portal fixture. |
| 128 | Retire scoped subscription, audit only changed row. | Hosted replay and history. |
| 130 | Existing SQL paging plus focused open queue contract. | Large authenticated queue. |
| 133 | Ignore corrupted stored operation ID. | Browser reload and uncertain submission. |
| 134 | Reject incomplete canonical receipt before attaching files. | Hosted journey. |
| 159 | Reject nonfinite page size before query; existing out-of-range behavior retained. | Large public catalog. |
| 165 | Move mobile CTA ahead of hero gallery; retains closed/active conditions. | Actual mobile viewport. |
| 175 | Domain regression for historical vs active work orders. | Database/browser creation. |
| 176 | Complete property address fallback in contractor summary. | Hosted contractor. |
| 178 | Parse retention timestamps safely and show creation date. | Authorized review. |
| 181 | ArrowDown focuses first link; Escape retains return. | Physical keyboard. |
| 182 | Return atomic changed-row receipt; audit only actual transition. | Concurrent real update. |
| 187 | Fence both new and frozen maintenance email delivery with owned unexpired lease. | External transport deferred. |
| 188 | Reject unsafe retry timestamps and missing frozen snapshots. | Real provider idempotency deferred. |

No migrations or production data edits. Existing deferred DNS and external mail work unchanged. Require exact PR and main CI, deployment and alias verification.
