# FAD follow-up batch 10 — 2026-11-30

16 separate historical FAD IDs not counted in batches 3–9. Base PR63 merge ea8e031. Real changes and targeted acceptance evidence; no blanket claim that every original acceptance criterion is closed.

| ID | Change and test | Still needed |
|---|---|---|
| 014 | Queue dispatch and inbound-claim failures retain independent queue results and expose 503. | Hosted scheduled queue metrics. |
| 015 | Recipient checked against current identity before receipt delivery, including frozen retries. | Live sender/provider test deferred. |
| 028 | Validate signing route identity/index, encode attachment filename safely; preserve no-store. | Hosted signed-in exact file retrieval. |
| 034 | Refresh exact signing detail after publish; block invalid IDs and missing version. | Manual signing/countersign workflow. |
| 036 | Invalid/missing deadline shows review warning instead of misleading status; no extension/closure on unverifiable deadline. | Existing expired reservation acceptance in SQL; actual operations journey. |
| 047 | Invoice and customer source timestamps require explicit zone; API/OpenAPI aligned. | Real provider compatibility. |
| 058 | Reject unknown invoice receipt; preserve complete corrected snapshot and empty line set. | Provider replay/updated invoice. |
| 067 | Validate payment receipt and test zero/negative corrections through same identity. | Actual provider correction. |
| 074 | Activation must return exact contract, ACTIVE and created move-in. | Hosted first contract journey. |
| 090 | Add SQL regression for stale published listing and indefinite occupied contract, no failed application persisted. | Full hosted transition. |
| 094 | Reject stale or contradictory accepted-offer receipts. | Cross-instance simultaneous acceptance already guarded by SQL; dedicated concurrency measurement remains. |
| 096 | Invalid media or listing target denied before privileged reads; existing owner permissions retained. | Owner browser journey. |
| 099 | Deduplicate action-specific scopes and exclude blank identities; no broadening. | Scoped authenticated acceptance. |
| 113 | External customer identity pair required at API boundary; atomic customer receipt verified. | Concurrent provider import acceptance. |
| 136 | Validate invite code/accepted application ID; direct invite path after successful application. | Two-account invitation journey. |
| 199 | Known conflicting external customer mapping on existing invoice enters review before domain write. | Hosted integration case. |

No new migrations; one rollback-only database test modified. Do not enable external mail or change DNS. CI and production readback required.
