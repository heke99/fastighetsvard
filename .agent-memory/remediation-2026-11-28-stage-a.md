# Remediation stage A — implementation record

Date: 2026-11-28. Plan: FAD-01–252. Baseline main: 8b63f0276a4ecbc6a02a582aff9412ce8b7b7b44.
Branch: remediation/fad-252-stage-a. No production deployment or migration. Do not mark any finding closed merely because a change was committed.

## Implemented or partially implemented
- 5115a1027: seed natural-key reuse (145), all SQL suites in CI (147 partial), coapplicant form (136), CSV formula neutralization (190), numeric zero serialization (191), literal e-mail lookup (202), invalid offer response (233), invalid sync type (245).
- f30a5099: responsive admin and contractor navigation (181/224/228), message wrapping (229), unit number labels (231), destructive media confirmation (235) and larger controls (223 partial).
- d68fc9ad: scoped invoice and contract lookup, ambiguity detection, party/unit and credit-origin validation (198/199/242/243; 197 and 205 partial), full signing asset hash check and version binding (248).
- 655b093a: registry-generated Next.js 15.5.29 lockfile (144 partial). Other dependency advisories remain.
- 31cf9ff0: forward-only migration 20261128122923_remediation_integrity_guards.sql, including main applicant withdrawal (211), blocked unit offer protection (195), termination and cancel status protection (215), external-reference collision rollback (139), invoice/credit identity and status transition guards (140/199/243), signing source existence checks (248), internal transfer audit value (237), constrained release of abandoned signing reservation (137 partial), active integration uniqueness (251).
- 732f590b: expanded SQL regression tests, explicit user-friendly review reasons.
- Current commit: serialize local Supabase CI to mitigate observed 54322 port collision, make e2e depend on database job.

## Verification
Historical commit 5115a1027 and f30a5099: verify job green. 655b093a: verify and security green; E2E smoke returned HTTP 200 for four public routes; database job failed with port 54322 already in use. 31cf9ff0: verify and security green, database/E2E pending when checked. Latest branch still requires full fresh CI. SQL fixtures are test data, not live records. Local cloning blocked by DNS. No claim of completed browser or authenticated end-to-end validation.

## Resume
Check latest CI logs. Correct any migration/test failures without weakening gates. Check unresolved high-priority findings incl. FAD-143/160/241, FAD-252 reply idempotency and the remaining register. Review all migration changes, grants and production preflight before any apply. No automatic old agreement termination, identity overdocumentation or DNS changes. Keep existing signing and accounting history. Track all 252 findings and newly discovered issues with independent acceptance criteria.
