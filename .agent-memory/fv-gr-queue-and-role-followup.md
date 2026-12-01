# FV-GR queue and staff access follow-up

## FV-GR-062 interest mail health

The maintenance and public intake email worker claims both interest mail event types, but the queue health query omitted those events. Operations saw zeros even when interest mail needed retry or had stopped. The existing six-queue shape remains stable and the shared mail worker now reports four maintenance and interest variants in its existing bucket. The SQL regression checks failed and dead-letter interest mail using the actual service role.

## FV-GR-046 staff organization role review

The admin organization-role editor now reviews effective permissions at organization and property level before confirmation. Property role assignments are retained unless the operator explicitly selects named assignments to remove. The existing owner-only service command remains available for the previous release; the current UI uses a versioned reviewed command and the deactivation action no longer accepts a role replacement. The reviewed command serializes via the existing organization lock, checks the chosen role plus permission and assignment snapshots, preserves last-owner protection, and returns a transactional receipt on retry. The role editor does not add new property roles. Local PostgreSQL proved preview is read-only, denial for ordinary staff, stale review after permission changes, denial of an unreviewed property selection, one explicit removal, retention of another property role and repeat receipt. Global lint and typecheck passed. The new browser workflow was not run in this worktree.
