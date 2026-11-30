# Twelfth FAD batch — 2026-11-30

Base: PR66 tested branch f16fb46aa4a500822c4e5dd52b3c0d6d022469d4. It has passed verify, security and database; release awaits its E2E/main gates. These are 15 additional IDs, not previously counted in batches 3–11. Most have older focused evidence; this follow-up addresses concrete residual risks and adds tests. No blanket full original closure.

| FAD | Change / targeted evidence | Remaining original acceptance |
|---|---|---|
| 004 | Page and photo smoke probes have a finite timeout and require 200, rejecting redirects and partial responses. | Negative real HTTP fixture for every page. |
| 009 | Unit report export rejects malformed/repeated pages rather than hanging or emitting duplicates; existing 1201-row test retained. | Large hosted export and stable concurrent snapshot. |
| 013 | Inbound worker rejects invalid claim receipts; persisted ingress returns 503 when processing throws; retry logs omit exception payloads. | Actual provider retry. |
| 016 | Offer send verifies exact application, SENT state and future expiry in persisted receipt. Existing SQL expiry/release scenarios retained. | Full candidate lifecycle in browser. |
| 043 | Unknown/malformed invitation claim outcome never permits destructive Auth cleanup; invalid expiry rejected before provisioning. | Real Auth outage/reconciliation. |
| 063 | Atomic maintenance assignment requires saved ID/order number/status receipt. | Hosted initial received-to-assigned journey. |
| 064 | Work-order status change requires exact identity and intended status before linked side effects; SQL remains authoritative for request synchronization. | Hosted linked request and supplier journey. |
| 065 | Missing, invalid or past booking time rejected before mutation; database retains supplier and transition guards. | Concurrent booking acceptance. |
| 068 | Unit media reads all pages and restores stable canonical ordering rather than truncating at 200. | Real concurrent cover/upload browser journey. |
| 080 | Invitation preview/claim scoped to organization and current recipient; expired/invalid dates fail closed, replacement receipt verified. | Real email and concurrent recipient edit. |
| 088 | Webhook payload retention validates real date and bounded integer receipt; refreshes review screen. Existing storage/DB retention safeguards retained. | Other retention categories and approval policy remain. |
| 114 | Only literal true confirms signing-code delivery; ambiguous receipt cannot report success. Existing resend/mail-failure test retained. | Real external email transport. |
| 120 | Missing page count no longer silently truncates invoice lines, duplicate/foreign/invalid rows fail closed. | Concurrent invoice snapshot and external provider acceptance. |
| 129 | Move workflow verifies matching completion identity/status before success, retaining immutable database command. | Full authenticated move-in/replay journey. |
| 132 | Property repository explicitly defaults to internal unless publication is literal true. | Real admin publication journey. |

All new targeted tests are authored, not yet reported as passing at this checkpoint. No new migrations. Production stays on approved exact main/READY deployment. FAD001, actual external email and DNS remain deferred. Do not write synthetic production data.
