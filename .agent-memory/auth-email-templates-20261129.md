# FaddeBo Supabase email templates — 2026-11-29

## Source changes

Six authentication and seven security notification templates now share the
FaddeBo green/cream layout, Swedish copy, `info@faddebo.se` and the canonical
legal identity. Editorial source is `scripts/build-auth-email-templates.mjs`;
generated files and variable contracts are in `supabase/templates/`.

`scripts/export-auth-email-config.mjs` produces a template-only 26-field
Management API patch. Security enable recommendations are a separate mode;
the local CLI notification sections stay disabled. No SMTP, sender or auth
policy changes are hidden in the template export.

The installed Supabase auth-js normalizes the first successful secure email
change confirmation to null user/session. `/auth/confirm` previously reported
this as an expired link. Both confirm and callback now redirect this successful
pending state to `/auth/adressbyte`, which explains the second inbox step.
Errors still fail, final confirmation returns to the profile, signup saved
application routing and recovery account hints are preserved.

## Executed local evidence

- Node 22.16.0: 47 passing tests across the new 25-case auth/template suite,
  the existing 19 production-hardening cases and 3 auth-return/CSV cases.
- TypeScript no-emit check passed on Node 22.16.0.
- Lint and function-grant checks passed.
- Account lifecycle (17), login/dashboard (10), and role/maintenance (28)
  verifier checks passed without changing their expectations.
- Generated-file freshness check and Python TOML parsing validated all 13
  subject/file mappings; exported patch has no notification enable flags.
- `git diff --check` passed after removing generated trailing whitespace.

## Evidence boundaries and resume point

No remote configuration, DNS, email send, git commit or deployment was
performed by this work unit. Root owns integration/build and live read-back.
The optional Go html/template harness is prepared but not executed here:
`/usr/bin/go` is an unrelated utility, and no Go compiler is installed.
Do not claim Go-rendering or mailbox/client delivery verification from the
passing source/route tests.

Export command: `node scripts/export-auth-email-config.mjs --output /tmp/faddebo-auth-templates.json`.
See `supabase/templates/README.md` for local configuration, optional security
flags, verification and the unchanged GET-link/scanner limitation.
