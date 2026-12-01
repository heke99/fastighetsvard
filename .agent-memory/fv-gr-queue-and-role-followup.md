# FV-GR queue and staff access follow-up

## FV-GR-062 interest mail health

The maintenance and public intake email worker claims both interest mail event types, but the queue health query omitted those events. Operations saw zeros even when interest mail needed retry or had stopped. The existing six-queue shape remains stable and the shared mail worker now reports four maintenance and interest variants in its existing bucket. The SQL regression checks failed and dead-letter interest mail using the actual service role.

## FV-GR-046 staff organization role review

The admin organization-role editor now reviews effective permissions at organization and property level before confirmation. Property role assignments are retained unless the operator explicitly selects named assignments to remove. The existing owner-only service command remains available for the previous release; the current UI uses a versioned reviewed command and the deactivation action no longer accepts a role replacement. The reviewed command serializes via the existing organization lock, checks the chosen role plus permission and assignment snapshots, preserves last-owner protection, and returns a transactional receipt on retry. The role editor does not add new property roles. Local PostgreSQL proved preview is read-only, denial for ordinary staff, stale review after permission changes, denial of an unreviewed property selection, one explicit removal, retention of another property role and repeat receipt. Global lint and typecheck passed. The new browser workflow was not run in this worktree.

## FV-GR-064 listing-media lock order

The property-scoped delete used a combined media/unit row-lock query. PostgreSQL locked the media first, while setting a cover image locks the unit first and then the media rows. The removal now discovers the unit without holding a media lock, uses the same unit-first order, checks the property authorization and rereads the image before deleting. An isolated local rollback-free synthetic clone reproduced the previous deadlock in two overlapping transactions with real `service_role` cover and authenticated property-owner deletion, then verified that both operations committed with the fix and retry returned exactly one persistent deletion receipt. The test clone was removed afterwards.

## FV-GR-071 integration review version fence

An admin screen timestamp was originally checked only in TypeScript. The SQL lock checked JSON payload equality, so a reason-only update in the interval could leave a stale approval eligible. The current app passes the timestamp to the same transaction, which checks it while holding the review row lock. A stored matching terminal receipt still replays. The preceding payload-checked RPC signature remains available and delegates to the same implementation during rollout. The local service-role regression rejected a stale same-payload review, passed a refreshed review, and replayed it using the older version. Chromium on the preceding exact f497cd7 app verified ordinary review, unresolved payment, and a lost committed customer decision response followed by retry with exactly one mapping, contact change, decision and audit.
