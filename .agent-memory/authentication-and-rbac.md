# Authentication and RBAC

Supabase Auth owns credentials and sessions. `User.authUserId` maps an Auth user
to the application profile; `Person` owns the human.

## Canonical account classes

- `superadmin`: the single owner class. It receives wildcard permission, lands
  on `/admin` and is the only class allowed to assign `superadmin` or
  `org-admin`.
- `property-manager`: Fastighetsvärd / förvaltare. It lands on `/admin` and can
  manage properties, units, listings, applications, contracts and maintenance
  according to seeded permissions.
- applicant: public self-registration without a staff role. It lands on
  `/mina-sidor` and sees applicant functions.
- tenant: applicant/person with `TENANT` person role. It additionally sees
  housing, contracts, invoices and fault reporting.

Role routing is centralized in `src/lib/role-routing.ts`. Navigation hiding is
only user experience; server permission checks and RLS remain authoritative.

## Account creation

Self-registration uses Supabase `signUp`, requires e-mail verification and must
never claim an imported person by e-mail. The app profile is created only after
verified Auth state by the database trigger.

The owner account is created or repaired by the one-time
`scripts/bootstrap-admin.mjs` command exposed as `npm run bootstrap:owner`.
Bootstrap environment variables must be removed after verified login.

Staff accounts are created by an authorized server action. Auth creation uses
`claim_mode=staff_invitation`; app profile and role assignment are completed by
the atomic `provision_staff_user` RPC. The user receives a recovery link and
chooses a password. No shared staff password is displayed or stored.

## E-mail flows

- Signup confirmation: Supabase Auth SMTP.
- Confirmation resend: Supabase Auth `resend`.
- Current staff invitation/recovery and public password recovery use Supabase
  Auth SMTP (`inviteUserByEmail`/`resetPasswordForEmail` according to the caller).
  Legacy app mail helpers remain compatible but are not a second Auth sender.
- Default sender/support/privacy/leasing: `info@faddebo.se`.
- Fault-report address: `felanmalan@faddebo.se`.

Auth email template source and SMTP setup are documented in
`docs/FADDEBO_EMAILS.md`. Hosted Auth settings must be applied separately from
the application deployment. Secure email-change first confirmation without a
session routes to `/auth/adressbyte`, not an expired-link error.

### Signup continuation (FV-GR-119)

On the local production build from `759c49f`, a request to `/auth/confirm`
on `127.0.0.1` stored both SSR cookie parts for that host. Next's request URL
used `localhost`, so the absolute signup redirect changed hosts. Chromium's
network trace showed no session cookies on the first application request at
`localhost`. A separate request back to `127.0.0.1` sent both parts and loaded
the application. This reproduction depends on local host normalization.

After successful signup verification that issues a session, `/auth/confirm`
now returns a same-origin relative `Location` from the validated signup
continuation. The destination keeps its query and fragment. The redirect
rejects normalized paths beginning with `//`. In local build
`6m8xk6rezobPp4jrFXDQM`, Chromium sent both cookie parts on the first application
request from both `127.0.0.1` and `localhost`. The redirect also worked with
JavaScript disabled and from a synthetic link on another local origin. The
probe used synthetic Auth links. Delivery of a real production verification
email remains unverified.

MFA, support impersonation and privileged-access review remain unverified.
Sensitive reads and exports require audit evidence.

## 2026-08-04 consistency rules

`current_user_context()` returns both `roleSlugs` and exact `roleNames`. Role,
permission and linked-person reads are constrained to the user's organization
(or global system roles). Organization-specific custom roles are staff roles
and route to `/admin`; `tenant` and `contractor` remain portal-only classes.

Custom roles require a human-readable responsibility description and canonical
`resource:action` permissions. Only a superadmin may create a role containing
the global `*` permission. This is enforced in both the server action and the
service-role-only PostgreSQL function.

FV-GR-038 (2026-12-01): invitation activation verifies a pending Auth account
against the invitation ID, person and organization in Auth administrator-owned
app metadata and the current confirmed mailbox. After an ambiguous creation, a
separate cookie-free client verifies the original password before the existing
atomic claim. Completed links redirect to login, including if the claim response
was lost. Legacy pending identities without trusted binding require support
review. SQL coverage exercises the service role, denial for untrusted and
foreign metadata, and one saved account. Focused Vitest also covers lost Auth
and claim responses.

FV-GR-037 (2026-12-01): tenant invitations prepare a durable delivery record
before contacting Resend. Retries use its original application origin, token
and provider key. The previous link is revoked only when provider acceptance
is followed by atomic database confirmation. An ambiguous delivery can be
retried within 23 hours. A request with a bound Auth identity already pending
must finish activation or be reviewed by support. The real service role SQL
suite checks preservation of the previous link, replacement and replay, and
denial after the address changes. Focused unit coverage injects provider and
confirmation failures without sending an external email.

Invitation replacement now serializes against a recent Auth creation reservation
using the same person lock. A rolled-back SQL test verifies that an active
reservation blocks replacement while preserving the previous link, and expired
reservations permit the workflow to continue. A local GoTrue integration probe
created a confirmed synthetic identity with trusted metadata, discarded the
success response, observed the duplicate creation rejection, authenticated with
the original credentials, and claimed exactly the bound resident account.
