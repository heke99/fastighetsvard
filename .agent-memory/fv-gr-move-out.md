# FV-GR-018 avflyttningsmoment

Staff can register each move-out step on the termination list before the final
date. The authenticated command stores the actor, timestamp, optional reference
and per-step revision, and audits each accepted change. Same-value retry returns
the saved record, while a stale update to a different value is rejected. The
portal does not receive staff-only references. Finalization takes the existing
locks and validates all four saved steps before changing tenancy, unit or
listing state. Existing completed cases still replay their stored result.

Deploy the app and migration together for move-out operators. In the
schema-first window, old move-out forms cannot finalize cases without evidence.
New app and old data can complete once staff have registered the four steps.

Local role-based SQL acceptance covers fabricated completion, resident denial,
recording, replay, revision conflicts, finalization and replay. The existing
suite also checks preservation of the next reservation and planned listing.

# FV-GR-019 avflyttningsbesiktningar

The termination list uses the existing Inspection records, scoped by
termination and inspection type. It supports booking, rescheduling and
cancellation for preliminary and final inspections. The current time and up
to ten most recent events per type are visible in staff and tenant contract
views. Portal history excludes actor identity. Timestamps display in
Europe/Stockholm and scheduling is guarded by the termination version and
an operation receipt. With an actual authenticated role, the local SQL test
proved booking, stale rejection, rebooking, replay of the earlier operation
without corrupting the new time, resident denial, cancellation, and both
resident schedule projections.

The ordinary browser paths passed against the merged local production build
on port 3365 using the staff, tenant and non-party sessions. Verification
covered book, reschedule and cancel, tenant current time and audit history,
denied non-party, reloading a saved checklist step and completed tenancy.
The reschedule was tested with the committed response deliberately dropped.
The same request recovered the stored result with one audit event, and a
second tab with a previously reviewed version could not cancel the new time.
The same scenario runs from the CI authentication E2E entry point.
