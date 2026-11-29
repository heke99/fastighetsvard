# FaddeBo email delivery — 2026-11-29

## Scope and canonical identity

User requested creation and correct connection of FaddeBo, Supabase and other
needed email templates, plus the Supabase email address. Branch
`feat/faddebo-email-templates` starts from main
`fc1d4796c8503110950da7d99d4cb1a6a93219ec`. This task preserves the preceding
UI/UX release. Existing completion/merge/production authorization is recorded
in the project release memory; no further permission is needed for the
reviewed application and schema delivery.

- Sender and reply address: `FaddeBo <info@faddebo.se>`, reply `info@faddebo.se`.
- Internal maintenance recipient: `felanmalan@faddebo.se`.
- Supabase: `Fastighetsvard`, project `dmigdfbvudzexvdnbvrj`.
- Resend: intended account `heke991`, domain `faddebo.se`.
- GitHub: `heke99/fastighetsvard`; Vercel: `fastighetsvard`, team `div3rsa`.

## What is implemented

13 Supabase files: six Auth actions and seven security notifications, with
subjects/manifest, deterministic generator and template-only management sync.
The sync command refuses an unexpected production origin or an active Send
Email Hook, backs up template fields only, and verifies the hosted readback.
On ambiguous PATCH failure it preserves the backup and requires a read-only
check before retry. It never copies the whole Auth GET response into a PATCH.
Secure email-change first confirmation now reaches `/auth/adressbyte` when
Supabase returns success without a session; the second inbox remains required.

22 application templates share Swedish HTML/plain text, branding, support
footer, escaping and action-link validation. Existing invitation, signing OTP
and maintenance send paths are connected. Legacy staff/reset helpers remain
available but do not duplicate the active Supabase Auth path. New payloads
freeze reply-to; old frozen payloads preserve their original bytes.

New forward-only triggers on Notification, Message and ViewingAttendee create
separate non-webhook OutboxEvent jobs. No historical records are backfilled.
Recipient checks enforce current same-organization source, non-anonymized
person and active verified account, current preferences and address. Generic
portal mails do not contain private free text. Source notifications without
a stable related ID use neutral update copy instead of stale action promises.
The worker encrypts and freezes payloads, bounds retries below the provider
idempotency window and requires current lease ownership immediately before
every send and at acknowledgement. Rebooking is a new genuine transition;
unchanged status updates and waitlist-promotion notifications do not double-send.

`PORTAL_EMAIL_ENABLED` defaults to false. Prepared catalogue-only templates
(such as invoice availability) do not imply that a business trigger exists.
See `docs/FADDEBO_EMAILS.md` and `docs/PORTAL_EMAIL_CONNECTIONS.md` for exact
source-to-template mappings and SMTP setup.

## Executed verification at source checkpoint

- Exact local tooling: Node22.16.0/npm10.9.2, locked npm install.
- Full `npm run ci` passed: lint and ACL static checks, template freshness and
  seven native Node sync tests, account/login/consistency guards, typecheck,
  908 unit tests in112 files, Next production build and renderer recovery guard.
  This full run preceded the final per-send lease fence. Afterwards39 focused
  queue/context/cron tests, TypeScript and the updated portal SQL suite passed,
  including expired/reassigned/completed lease rejection. Require final CI on
  the committed source (the added cases make910 unit tests).
- Isolated PGlite PostgreSQL replay applied all127 canonical migrations;
  portal mail, function grants, viewing/move and existing maintenance/export
  SQL suites passed. Auth/Storage fixtures are emulated in this local harness;
  the release CI database job must also pass on real local Supabase/PostgreSQL.
- 35-template self-contained gallery exported with synthetic data, original
  Go placeholders retained, preview links disabled and Auth logo embedded.
  HTML is not proof of delivery or Gmail/Outlook rendering. Cloud browser
  could not reach the local preview server; no visual browser pass claimed.
- Hosted read-only preflight: all126 prior migration version/name pairs match
  the repository, no duplicate versions, and the eight previous UI/UX stored
  SQL hashes match. New portal functions/triggers/index and migration are absent.

## Release checkpoint and safe continuation

At this source checkpoint, the new migration, merge and production promotion
are not yet asserted. The release PR is the authoritative journal for executed
CI/deployment outcomes; do not create a new code/CI cycle solely to embed the
resulting commit's own SHA here.

1. Require all four CI jobs on the final reviewed PR head.
2. Apply only `20261129100750_portal_transactional_mail.sql` to the correct
   hosted project. Verify exact stored SQL bytes/hash before normalizing the
   connector-assigned history version to the canonical filename, if needed.
   Keep statements/name unchanged. Verify127 versions/names, function ACLs,
   triggers and index. On ambiguous apply result, inspect before any retry.
3. Merge with an expected-head guard, require final main CI, then verify and
   promote the exact READY Vercel production build and read back live aliases.
   Keep the new portal email flag off while the sender domain is unverified.
4. Finish hosted Auth setup via authenticated Supabase Dashboard or the prepared
   Management API script. Dashboard sign-in was required; no local access token
   was available and the database connector cannot change Auth configuration.
5. Resend domain was observed as `failed`; DNS has not been changed and real
   email has not been sent. The earlier user DNS deferral is not silently
   overridden. Verify the domain and agree a test recipient before a send test.

SMTP uses `smtp.resend.com`, port465, username `resend`, a Resend sending API
key as password, sender email `info@faddebo.se`, sender name `FaddeBo`.
Vercel's RESEND_API_KEY alone does not configure Supabase SMTP. Resend domain
verification does not provision an incoming mailbox or forwarding rule.
