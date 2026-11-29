# FaddeBo Project Memory

This Git-versioned memory gives future sessions a compact, verified resume
point. It is navigation and decision history, not runtime source of truth.

## Active task

The active task is the 2026-11-29 FaddeBo email template and connection delivery.
Start with `email-rollout-20261129.md` and `docs/FADDEBO_EMAILS.md`. The user asks
for the templates to be created and connected, including the correct Supabase
sender. Hosted Auth configuration and real inbox delivery remain separate
evidence boundaries; do not infer them from a successful code build.

The preceding original280 UI/UX delivery is preserved in
`uiux-release-current-state.md`, `uiux-final-completion.md`,
`uiux-completion-matrix.json` and the four `uiux-final-*` owner reports.
Its historical task list must not restart during the email task. Final hosted
UI/UX evidence remains in its canonical PR20 journal and release PR.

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
