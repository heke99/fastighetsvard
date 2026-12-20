# F review — local 2026-12-20

F17–19 now count unread notifications independently of messages and preserve
the inbox type, important/unread state, case and search filters. Message and
notification shortcuts use independent lists and pagination.

F70–72 use the displayed six contact fields as a version. The authenticated
RPC checks the actor and organization, locks the row, handles a saved retry,
returns changed field names on conflict and audits only changed field names
in the same transaction. Authenticated direct Person updates are revoked.
Profile feedback compares current values against the last saved baseline.
F73 compares the prior preference under lock and respects refreshed props.
F69/F74 preview and send bind the actor, organization, selected property and
building, reviewed subject, body, importance and ordered audience at the
database boundary. Prior audience-only previews cannot initiate new sends.
Previously committed identical requests still take the receipt path.

Local evidence includes targeted Vitest, static grants, Chromium at 390 and
1440 px with simulated actions for F72/73 and isolated PGlite for stale edits,
cross-person attempts, audit rollback, preference conflict, template rejection
and changed messages. PGlite uses fixture identities and simulated audience
and receipt functions. No production reads or writes for this stage.

Resume by applying 20261221060000 and 20261221060100 to an isolated Supabase
copy. Refresh PostgREST metadata, reload old clients and require new previews.
Run verify_function_grants, verify_grants_and_guards, verify_staff_communications,
verify_uiux_portal_completion and e2e-uiux-concurrency with real test sessions.
The application and migration need a coordinated release because old profile
and preference writes must fail closed. Keep direct updates disabled on rollback.
