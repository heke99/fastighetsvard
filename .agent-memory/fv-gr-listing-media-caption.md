# Listing media caption versions — FV-GR-109

Migration `20261203123120_version_listing_media_caption` adds a per-image
caption version. Its trigger increments the version on a changed caption,
including a change from an older app instance. The authenticated command
`update_listing_media_caption_versioned` checks organization and property
scope, then compares and writes while holding the media row lock. An identical
retry can confirm the current value without advancing the version again.

The admin publication snapshot returns the text and its version together. An
older tab keeps its draft at a conflict and displays the saved text. Staff can
accept the saved text or keep their draft and submit it against the reviewed
version. The image remains shared by the unit's listings. Deploy the migration
before the new app. Older app instances can continue reading and writing the
original caption column during rollout.

## Local verification on the combined owner candidate, 2026-12-03

- Chromium with a scoped property owner exercised both choices after a
  conflict. The first caption remained visible to an anonymous visitor after
  the old write was denied. A subsequent reviewed write updated the public
  caption. The synthetic listing had a real local Storage image. Dropping the
  response after commit kept the draft available. An identical retry confirmed
  the saved version without another write.
- Two overlapping authenticated database connections were observed. The
  second waited on the first update, then returned a conflict and the current
  version. Exactly the first caption was persisted.
- `supabase/tests/verify_listing_media_caption_version.sql` covers a matching
  retry, a denied property, older app writes, snapshot readback and clearing a
  caption. The full owner browser journey in
  `scripts/e2e-operational-recovery.mjs` retains the two-tab regression.
- Typecheck, lint, function grants and 84 targeted unit tests passed.

Resume on exact revision CI. This entry records local evidence and no
production deployment.
