# Maintenance staff state and clean SQL gate — 2026-11-28

## Scope and ownership

The UX agent completed the two earlier E acceptance gaps with `20261128230000_maintenance_staff_read_and_due_date.sql`: personal receipts for displayed resident communication and an explicitly chosen, nullable calendar service date. The parent reviewed the UI/actions and shared function-grant registries. This work unit independently reviewed the SQL boundary and owns `supabase/tests/verify_maintenance_staff_state.sql` plus the isolated fresh-database gate.

Receipts are personal, not a team-wide read marker. Initial request content uses its exact returned content hash; resident replies use the actual displayed IDs. Internal notes, staff replies and historical comments with unknown provenance do not become resident unread messages. Service dates come only from an explicit staff action, never from invented priority-based SLA hours. They have a separate optimistic version and PT409 conflicts.

## Independent SQL review

- All three new RPCs execute only for authenticated sessions and obtain their organization/user from the canonical session helpers. Maintenance read permission is required; changing a service date additionally requires maintenance update permission. Property-scoped roles do not acquire organization-wide maintenance permission.
- Raw receipt reads/writes remain revoked from anonymous, authenticated and service roles, with RLS enabled. The definer commands scope both the request and receipt user; a client cannot choose another staff member's receipt identity.
- Request `FOR SHARE` plus exact displayed IDs preserves later resident replies as unread. A changed initial-content hash rejects the entire acknowledgement before any receipt writes.
- Service date changes lock the request `FOR UPDATE`, compare their own version, preserve request status, and write an audit event only for an actual change. No-op saves and clears keep their current version.
- Queue filtering and exact count occur before paging. Protected related contact details remain masked. A person filter also requires the person-card permission boundary, same organization and a true global system-owner role for protected identities, with the required access audit.
- The final source uses a volatile queue function because protected-person filtering writes an access audit. It distinguishes a genuine system owner from a historical custom local role named superadmin. The receipt CHECK explicitly rejects a NULL initial snapshot, and the new authorPersonId FK has its own partial index.

## Actual SQL regression

The fixture uses real `SET LOCAL ROLE authenticated`, separate staff accounts and canonical reply/acknowledgement/date commands. It verifies:

- Separate staff A/B unread state; queue reads do not acknowledge anything.
- Exact page IDs acknowledge only the original displayed replies, leaving a reply which arrived later unread.
- Internal, staff and legacy unknown comments are excluded from resident unread counts.
- Duplicate/null/internal/foreign-request comment-ID inputs are rejected, and stale original hashes leave no partial receipts.
- A reader may acknowledge their own displayed communication while remaining unable to change a service date.
- Tenant, inactive and property-scoped accounts cannot invoke staff functionality. Another organization's staff sees no foreign request and cannot acknowledge or update it.
- Person filters require persons:read, reject foreign/protected persons for ordinary staff and reject a legacy local superadmin-named role. A genuine owner succeeds with a real access audit while contact data remains masked.
- Explicit service date set, clear, no-op, stale-version conflict, invalid infinite/negative inputs, unchanged communication hash/status, and exactly two actual-change audit events.
- Paging over 55 matches, no duplicate page rows, exact count on an empty page, unread filtering before pagination, priority/oldest/numeric searches, foreign-property exclusion and bounded/validated paging input.
- Stockholm calendar-day states and overdue/upcoming/none/set filters, including exclusion of closed/rejected cases from overdue counts.
- The receipt table's RLS/raw grants and the authenticated-only RPC execution surface.

The candidate migration and test were first run inside a rollback-only transaction on the clean 117-migration baseline. After the final source was frozen, the migration was applied to that isolated database and the complete SQL suite ran. The only initial full-gate failure was the shared grant test's assumption that every registered RPC must also be executable by service_role; the parent corrected that test to require service_role denial for these exact three session-only functions. No grant was expanded.

## Final clean replay evidence

A new database was created from template0, separate from the browser-fixture database. Real local Auth and Storage platform migrations were replayed, followed by the canonical repository chain and seed. The temporary Storage bootstrap process used separate ports and stopped after schema setup.

- Auth platform migrations: **60 passed**; uid/jwt/role helpers verified.
- Storage platform migrations: **39 passed**.
- Canonical application migrations: **118/118 passed**, with stored source hashes checked before final verification.
- Baseline outbox rows: **0**; no browser fixture rows were copied into this database.
- Final continuous SQL run: **38/38 suites passed**, including function grants, the new staff-state/conflict regressions and the legacy webhook-outbox test.
- Final successful run finished at **2026-11-28 19:19:35 UTC**.

Local evidence is `runtime/clean-sql-results.json` and `runtime/089-final-clean-sql-rerun.log` outside the repository. The structured report contains all 118 migration proofs and all 38 test source hashes. The final staff-state and grant-test files were checked against those hashes after execution.

The SQL/test sources are frozen. The parent/runtime agent owns the remaining production-mode local browser acceptance and consolidated unit/type/build report. No hosted migration, production write, commit, push, deployment or remote CI was performed by this work unit.
