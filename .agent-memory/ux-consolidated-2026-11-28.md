# Consolidated UX completion — 2026-11-28

## Release status superseding this implementation checkpoint

This consolidated work was delivered through PR #20, followed by the scanner
repair in PR #24. Main `13de537f444eab535ebd0f5b5f1a472938014e7b` passed all
four CI jobs, the eight forward migrations were applied and verified, and
the exact READY production deployment, three aliases and eight live HTTP
checks passed. The detailed hosted record is maintained in
[PR #20](https://github.com/heke99/fastighetsvard/pull/20).

The user then authorized completing and releasing O. Its new, explicit
operational definition and additional acceptance are in
[the O report](ux-stage-o-2026-11-28.md). It does not recreate the unavailable
original UX-001–280 list. O includes concurrent main PR #25. Resend DNS and
external email delivery are deferred at the user's request. The historical
release instructions below must not be used to repeat already applied work.

## Original source checkpoint

Repository: `heke99/fastighetsvard`. Branch: `ux/portal-foundation-stage-a`.
Release record: [PR #20](https://github.com/heke99/fastighetsvard/pull/20).
The branch includes main `34b1d1be975c7f89da989d99a2094aa068dd3333`
through local merge `3153bf4`. Concurrent FAD changes are retained.

## Scope and evidence boundary

The user requested completion of the whole documented UX continuation and
explicitly deferred new CI until the work was consolidated. No incremental
push or CI was used while completing this work. Local verification continued
throughout.

The three earlier UX checkpoints are historical implementation notes. They
describe grouped capabilities and selected numbered examples; they are not the
original UX-001–280 acceptance list. That original list could not be recovered
from the available repository, history or project sources. In particular, the
meaning of group O is not defined. Do not fabricate an O scope or claim that
280 individually specified criteria were accepted. This UX work also does not
reclassify the separate FAD-001–252 register.

## Concrete implementation

- Administration has role-ordered navigation, permission-filtered shortcuts,
  property context, exact property counts and server-scoped global search.
  Dashboard links preserve the same filters as their metrics, including the
  30-day move-in/termination windows and failed delivery/integration views.
- Property, unit, listing, application, maintenance and work-order records have
  focused detail workflows. Exact record/person/property filters are retained
  through list navigation. The listing unit picker searches on the server and
  pages authorized results rather than searching a capped browser array.
- Listing editing preserves input, autosaves drafts, retains a precise server
  version and requires deliberate publication. Unsaved navigation supports
  save/leave/stay; cancelling a pending save-and-leave cannot later navigate.
  Media supports previews, captions, cover selection and concurrency-checked
  ordering.
- Listing creation reuses one canonical idempotent operation. Lost replies,
  partial uploads and expired signed upload grants retain stable file IDs.
  Only confirmed failed files are retried; already committed media is
  acknowledged without duplication. An explicit reviewed recovery path can
  end an uncertain attempt.
- Property photos are registered for deferred cleanup before upload and
  adopted atomically with a versioned property edit. Cleanup uses row locks,
  leased claims and fenced acknowledgements; a stale worker cannot delete a
  photo while it is being adopted.
- Staff maintenance and contractor work-order views have scoped filtering,
  focused actions, real booking information, shared communication, separate
  internal notes, paged history and private attachment previews/downloads.
  Contractor scope comes from the signed-in supplier. Author names come from
  authorized Person records; protected identities remain masked.
- Staff unread state is personal. Only the visible original request snapshot
  and visible resident-comment IDs are acknowledged; list rendering, prefetch,
  unseen pages and later replies are not. Optional service dates use the
  Stockholm calendar, a separate version and atomic audit, with filters before
  paging. Existing requests receive no inferred deadline. See
  `ux-completion-maintenance-reading-deadlines.md`.
  Both reading and date changes return their precise action results without a
  whole-page background refresh. The date form displays the confirmed version
  and the server's Stockholm calendar day, while preserving other unsent forms.
  Other staff changes are read on explicit fresh navigation; no automatic
  realtime synchronization is implied.
- Resident reporting retains failed input and files, shows a saved-case
  receipt and can finish attachments on the existing request. File claims bind
  request, operation, slot and actual content hash. Repeated replies reuse the
  original operation; users without an active tenancy get relevant contact and
  history routes.
- People link to their exact authorized contracts, invoices, applications and
  cases. Application decisions and offer acceptance have pending/error states
  and explicit confirmation while retaining the canonical domain commands.
- Signing preserves OTP/consent state, uses the server's expiry, supports
  resend and distinguishes an individual signature from a completed contract.
  Termination validates real calendar dates and retains pending-review
  semantics. Invoice payment details include amount copying.
- The document catalog filters before paging and preserves private file
  authorization. Inbox lists do not mark items read; opening an item changes
  only that item's receipt. Settings cover users, roles and API keys with
  permission-filtered navigation and one-time key-secret display.
- Public search has visible active filters, clear empty/out-of-range recovery,
  floor filtering, accessible image/floorplan dialogs and mobile navigation.
  Query controls use normal document links like the GET filter form after
  actual browser testing found a completed RSC response could leave a soft
  query-clear navigation pending.
  The maintenance queue/detail/back/filter links and its independent history
  pagination use the same document navigation after a matching list-to-detail
  browser failure. Other administration pagination keeps its existing default.
  Shared loading, error, missing-record, focus and touch-target behavior is
  present across the portals.

The final scope reconciliation's historical unread/SLA notes are implemented
as personal visible-item receipts and an optional service target. No service
hours or contractual SLA policy are inferred for existing records.

## Database rollout and compatibility

Production preflight found 110 canonical migrations through
`20261128164328_explicit_service_profile_and_invoice_reads`.
Apply the new forward migrations in filename order before the new application:

1. Explicit service-role repository table privileges.
2. Non-recursive ApplicationMember/ContractParty read helpers and policies.
3. Idempotent listing creation using the existing operation protocol.
4. Versioned listing/property/unit editing, media ordering and photo staging.
5. Filtered, paginated portal document catalog with the old signature retained.
6. Leased media-cleanup claims and atomic property-photo adoption.
7. Non-retryable business conflict errors for canonical RPC commands.
8. Staff maintenance unread/service-deadline metadata and commands.

The queue ACL is deliberate: service_role retains INSERT for upload
registration but cannot raw-SELECT/UPDATE/DELETE ListingMediaDeletion. Old
application workers therefore stop before reading a newly staged photo.
The new worker exclusively uses SECURITY DEFINER claim/finish commands. An
application-only rollback leaves cleanup paused; it must not restore old raw
queue privileges or delete staged media blindly.

Actual browser conflict testing exposed a PostgREST retry loop caused by
application-raised SQLSTATE 40001. Deterministic stale-version, expired-stage
and claim-race errors must use PT409; real database serialization failures
retain 40001. The forward migration preserves canonical function signatures,
guards and ACLs. See Supabase's
[official explanation](https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b).

## Verification record

- 73 Vitest files / 577 tests passed in the final consolidated run, including
  public navigation, pristine service-date refresh, local image CSP and 12
  local-database destination guards. PT409 and legacy 40001 UI feedback are
  covered by the 42 listing-action cases. The final run also includes the
  maintenance document-pagination and authoritative service-date receipt
  regressions after the browser findings below.
- Typecheck, lint (118 canonical migrations), static function grants (72 static
  RPC names / 52 authenticated / 66 service-only / 0 anon), account setup (17),
  login recovery (10), role/media consistency (28), and the final production
  build passed.
- A clean template0 database installed all 118 canonical migrations after 60
  Auth and 39 Storage platform steps. All 38 SQL suites then passed in one
  complete run. Seed/outbox state was clean; the older browser-fixture outbox
  assertion was not used to misclassify a product failure.
- Eight real two-session database scenarios passed: duplicate application,
  viewing capacity, competing offer, contract version, activation replay,
  disjoint worker claims, operation claims and listing creation replay.
- Five real photo cleanup/adoption races passed, including denial of the old
  worker's raw queue read. All eight command races and five photo races were
  repeated successfully with the final PT409 behavior.
- Actual Storage deletion exposed a HEAD response with HTTP400 and no usable
  missing-object body. The worker now verifies that ambiguous response using
  a metadata GET and accepts only explicit missing-object evidence; unknown
  400/403 errors retain the queue item. Focused worker/webhook regressions and
  the real photo-adoption/cleanup browser flow passed.
- Real browser evidence includes authorized navigation, cross-organization
  and protected-person denial, document paging/private download, precise inbox
  receipts, offer acceptance, OTP signing/final PDF, notice submission, lost
  reply recovery, unsaved-navigation cancellation and partial media recovery.
  All 27 distinct acceptance scenarios have passing evidence. The last three
  maintenance scenarios passed together after the final production build,
  including actual list/detail/history/back clicks, personal read races,
  permission denial, mobile layout, date conflicts and unsent-input retention.

The complete executed scenario record is in `ux-runtime-verification.md`.
The final local build and browser batch passed with zero browser JavaScript
errors. CI, hosted migrations, merge and production
smoke are separate gates recorded in the PR; they must not be inferred from
these local results.

## Environment and limits

The disposable local stack uses Node 22.16.0, real PostgreSQL, Supabase Auth,
PostgREST and Storage, and a rendered Chromium browser. Fixtures refuse
non-loopback destinations. Production-mode tests enforce CSP; local HTTP
origins for connections and images are allowed only when both app and API are
loopback and neither VERCEL marker is present. The local gateway implements the CORS normally
provided by Kong.

Captured local OTP/mail verifies application behavior, not external SMTP,
provider delivery, physical phone cameras or all browser engines. Production
preflight advisories are an existing separate baseline; this UX release does
not claim that all historical advisories or FAD findings are closed.

## Exact release continuation

Local implementation and verification are complete. Make one consolidated
commit/push and require green final-head CI,
apply and verify the forward migrations, merge PR #20, verify the resulting
Vercel production SHA/READY state and smoke the existing production domain.
No new domain, DNS or mail-provider configuration is required by this change.
