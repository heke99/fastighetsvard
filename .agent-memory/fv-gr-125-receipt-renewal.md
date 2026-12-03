# FV-GR-125 · Guest receipt renewal

Guest maintenance and interest forms receive the first recovery proof when
the page renders. A form left open for more than 24 hours can still be valid
for submission, so the browser must refresh the recovery proof before starting
the same durable operation when the proof is expired or close to expiry.

`PublicIntakeForm` retains the operation ID, captures the enabled fields before
disabling the form and saves only the refreshed proof and operation ID to
session storage before the submission action. It retains the user's in-memory
fields if renewal fails and does not send the write. Fresh proofs and the
native server-action form retain their previous submission path.

`renewGuestIntakeRecoveryProof` checks the original signature for the exact
operation, intake kind and brand. It checks the active brand and organization
and refuses to extend a saved receipt's expiry. An authentic original proof
from an unsent form can be renewed without a new operation ID. This is a
read-only check. The existing PostgreSQL command remains authoritative for
the write, idempotency and concurrent submission.

The focused local suites for intake receipt, media/intake regression and
renewal passed. They cover both intake kinds, cross-scope and altered proofs,
expired receipts, a saved operation and an unavailable read. Exact candidate
CI and the Chromium interrupted-response scenario remain the release gates.
