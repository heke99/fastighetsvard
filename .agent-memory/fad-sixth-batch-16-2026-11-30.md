# FAD follow-up batch 6 — 2026-11-30

16 distinct IDs additional to PR60; six implementation changes and focused regression/contract checks. Tests are newly authored, not yet executed at this checkpoint.

| ID | Change or proof | Remaining |
|---|---|---|
| 055 | Normalize metadata whitespace, fallback title and noindex test. | Actual public crawler/page. |
| 061 | Do not render empty listing grid when only unavailable favorites remain; rendered remove control. | Browser removal and refreshed overview. |
| 073 | Interpret UTC database offset formats consistently in contractor booking field. | Browser booking across DST. |
| 076 | Render submitted material and work comments in actual admin summary. | Persisted workflow. |
| 077 | Existing supplier account invitation and identity wiring contract. | Real invitation/activation. |
| 084 | Render exact application withdrawal identity and explicit confirmation. | Database/browser withdrawal. |
| 089 | Exact cent balance including fractional subtraction and credit. | Authenticated API acceptance. |
| 098 | Render paging beyond 100, preserve filter and page size; source wiring. | Hosted large list. |
| 102 | Render paging beyond 200, preserve protected-only search; source wiring. | Hosted large list. |
| 106 | Scoped portal detail link contract. | Browser archived listing history. |
| 118 | Preserve sort on filter submit source contract. | Browser search. |
| 169 | Main applicant offer response wiring on detail. | Browser response. |
| 170 | Canonical machine-readable UTC deadline; Swedish display regression. | Browser offer response. |
| 180 | API key status fails closed for invalid expiry and treats unzoned PostgREST time as UTC. | Authenticated API and admin display. |
| 183 | Actual restriction parser rejects wildcard/unknown scopes and CIDR; accepts valid addresses. | Admin/API integration. |
| 184 | Display decimal work cost without integer rounding; parser plus rendered summary. | Persisted approval. |

No migrations or production data edits. Source-only checks are not user journey acceptance; do not mark any finding closed until appropriate CI and deployment evidence. Local clone unavailable in this session. Keep PR53 migrations and PR60 separate, and verify exact integration head before release.
