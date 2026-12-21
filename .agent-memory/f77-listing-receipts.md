# F77 · Internal listing receipts

The public webhook contract includes listing.published. The separate
listing.status_changed record has no consumer. Existing status transitions
and move-outs retain their idempotent audit receipts. Migration
20261221120000 completes internal receipts locally with webhook eligibility
disabled, zero delivery attempts and no provider reference. It leaves leased,
failed, previously attempted, pre-dispatch and recipient-bearing history alone.
Never replay those records as publication messages.

Targeted PGlite verification failed before the migration and passed afterward,
including replay, unchanged publication and mail jobs, legacy backfill and four
exclusions. Before release run the full Supabase suite. After rollout compare
the untouched public listing and the count of eligible untouched status
receipts, and verify no new deliveries resulted from this change.
