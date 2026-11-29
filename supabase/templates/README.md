# FaddeBo authentication emails

These 13 generated HTML files belong to Supabase Auth. Application events
such as maintenance, applications and contract signing use `src/lib/email.ts`
and their existing domain delivery flows instead.

The sender stays `FaddeBo <info@faddebo.se>`. The legal identity is
Östgöta El Teknik AB, org.nr 559350-5620. `SiteURL` controls links and the PNG
brand asset; production must use the canonical FaddeBo origin.

## Editing and export

Edit the catalog and shared layout in `scripts/build-auth-email-templates.mjs`:

```sh
node scripts/build-auth-email-templates.mjs --write
node scripts/build-auth-email-templates.mjs --check
node scripts/export-auth-email-config.mjs --output /tmp/faddebo-auth-templates.json
```

The exported JSON contains exactly 26 template subject/body fields for
`PATCH /v1/projects/{ref}/config/auth`. It does not change SMTP, sender,
redirects, account behavior or notification enable switches. The exporter
has no network access or deployment side effects.

Security notification recommendations are deliberately a separate export:

```sh
node scripts/export-auth-email-config.mjs --security-recommendations --output /tmp/faddebo-security-notifications.json
```

Check SMTP, the verified sending domain, support routing and any enabled
Send Email Hook before applying notification enable flags. The matching
local sections in `supabase/config.toml` remain disabled by default.

## Authentication behavior

- Signup, invite, magic link, recovery and email change use the existing
  `/auth/confirm` verifier with `token_hash`. It establishes the SSR cookies.
- The signup template retains `next=/mina-sidor`; the verifier restores a
  safe application destination from `signup_next` metadata.
- Invite and recovery keep `/aterstall-losenord` and its verified account hint.
- Secure email change may return no session after the first valid link.
  Both auth routes show `/auth/adressbyte` for that pending state. Only the
  completed change returns to the profile.
- Reauthentication displays `{{ .Token }}` without a sign-in URL or a
  hardcoded OTP length. Preparing this template does not add a new user flow.
- Security notifications contain informational links, never verification
  tokens. They only send for enabled Supabase events.

Go variables remain in their normal escaped HTML/text/attribute contexts.
Links use `&amp;` in HTML. Disable provider click tracking for auth emails.
The existing GET verifier consumes the token when opened; these templates
do not add a scanner-resistant confirmation screen.

## Verification

```sh
npx vitest run tests/auth-email-templates.test.ts tests/auth-return-report-csv.test.ts
```

An optional dependency-free Go engine check can be run where the Go compiler
is installed. It renders all templates with hostile sample field values and
checks escaping, OTP output, origins, token hashes, types and fallback links:

```sh
go run scripts/verify-auth-email-templates.go
```

Neither command sends email. Template checks do not prove external delivery
or hosted configuration; those need separate read-back/provider evidence.
