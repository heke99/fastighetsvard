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
