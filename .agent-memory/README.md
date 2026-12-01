# FaddeBo Project Memory

This Git-versioned memory gives future sessions a compact, verified resume
point. It is navigation and decision history, not runtime source of truth.

## Active task

Complete the FAD-001–252 remediation and original acceptance register, with FAD-001 explicitly paused. Merge and production delivery are authorized after all release gates pass. Do not restart the separate original280 UI/UX delivery or the completed Hosted Auth template setup.

All 252 original entries and closure requirements are now recovered. See `fad-source-index-001-252.md`, the canonical `fad-status-001-252.md` register and the 2026-11-30 domain checkpoints. Original source recovery is not verification. Keep the original reports and reproduction data private.

Resend DNS and external email delivery remain deferred under the existing user decision. Preserve current Strato/Auth configuration. Production business data must not be changed by fixtures.

## Required read order

1. `AGENTS.md`
2. `current-state.md`
3. `open-blockers.md`
4. `next-actions.md`
5. `canonical-architecture.md`
6. Relevant domain documents
7. `decisions.md` and `known-failures.md`

## Authority

Active code → current database schema → executed tests → runtime evidence →
canonical documentation → active ADRs → this memory → old reports.

Record evidence and label uncertainty `UNVERIFIED:` with a concrete
`Required verification:`. Move superseded decisions or stale reports to
`archive/`; never blend incompatible models.

Update memory in the same task as code. Only executed, passing work belongs in
`completed-work.md`. Keep `current-state.md` short and always leave an exact
file/function/command resume point.

Never store credentials, `.env` contents, tokens, private keys, personal
numbers, tenant documents, customer data, production rows, full conversations,
chain of thought, large terminal logs or source-file copies here.

## Public website wording (2026-12-01)

- `public-language-20261201.md`: landlord voice, preserved public information,
  unchanged form behavior and release continuation.

## Current completion batch (2026-12-01)

- `fad-completion-20261201.md`: integrated 196/220/237 work and exact verification boundaries.
- `fad-146-enforcement-2026-12-01.md`: prepared main ruleset and remaining administration/enforcement requirements.
- `next-react-hydration-replay-20261201.md`: final-main React418 failure, exact upstream correction, renderer controls and release continuation.

## Earlier domain checkpoints (2026-11-30)

- `fad-media-and-detail-20261130.md`: private image variants, durable media recovery and full detail histories.
- `fad-154-20261130.md`: resumable tenant import and bounded retention.
- `fad-201-20261130.md`: API key telemetry contention and actual database measurement.
- `fad-signing-package-20261130.md`: PDF validation and complete immutable signing packages.
- `fad-246-durable-sync-20261130.md`: fenced synchronization, checkpoints and atomic command receipts.

New SQL, Storage and browser acceptance must pass the exact-head CI before any finding is recorded as fully verified.
