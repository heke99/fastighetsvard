# Stage C remediation — 2026-11-28

Baseline main 216010917cc8c55bd8c62bdf7ae9da522b53a8b8. Stage A/B and 107 production migrations remain live; Stage C is not merged or applied in production.

- FAD-143: service-only report and external customer/tenant views protect named identities. Direct customer read/update and protected identity matching are blocked. SQL migration 20261128144049_stage_c_protected_identity.sql applied in separate test branch, protected-identity regression passed. Other disclosure paths (e.g. free-text data and existing integration review payloads) need independent acceptance.
- FAD-148/185 (partial): independent integration pages, exact totals and searchable match candidates; embedded relation count and contract filter; keyset paging of external references. Other capped lists remain.
- FAD-160: bind SSR OTP/PKCE and fragment recovery to actual verified Auth user. Plain route access without linked account no longer displays the reset form. Unit tests added; real Auth invite/reset and cross-account browser acceptance remain.
- FAD-156: validate outbound webhook destinations on create and delivery; only public IPv4-resolving HTTPS DNS names on port 443, pinned TLS destination, original SNI/Host, no redirects. IPv6-only and nonstandard ports not supported by this policy; 0 active subscriptions observed in production preflight. Unit and worker tests added; test real delivery before release.
- FAD-241: existing Stage A invoice-review remapping protection reinforced with failure regression tests; not a new separately fixed domain behavior.

Staging tests passed: verify_schema, verify_rls, verify_function_grants, verify_api_idempotency_uncertainty, verify_protected_identity_exports. First synthetic test lacked required primary brand; corrected fixture passed. No production data mutations. Stage C CI and preview must pass on final revision; then production migration and merge. Full FAD register, authenticated browser acceptance, live email, concurrency/load and unresolved high-priority items remain. No DNS changes.

PR #7: https://github.com/heke99/fastighetsvard/pull/7
