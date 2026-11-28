# Architectural Decisions

## ADR-0008: Acknowledge maintenance actions without background page refresh

Status: ACCEPTED — 2026-11-28

Real browser tests observed a completed RPC and complete RSC response while a
client transition remained pending. Native query navigation resolves the
affected public and maintenance list/detail/history controls. Personal read
receipts and service-date actions now return their exact results without
whole-page revalidation. The date form uses the confirmed version and server
calendar day, preserving dirty values and other unsent forms. Explicit fresh
navigation reads other staff changes; automatic realtime synchronization is
not part of this workflow. Do not restore background revalidation or add a
success reload that discards unsent replies. Details and final browser evidence
are in `ux-runtime-verification.md` and
`ux-completion-maintenance-reading-deadlines.md`.

## ADR-0007: Personal reading receipts and explicit service dates

Status: ACCEPTED 2026-11-28

Staff read state belongs to the current authenticated user and exact visible
items, not a team-wide flag or a timestamp that could consume unseen replies.
The original request uses a content snapshot; resident replies use immutable
comment IDs and explicit actor provenance. Service targets are optional
calendar dates selected by authorized staff, independent of priority and work
bookings, with a separate version and audit. No automatic SLA policy is
inferred. See `ux-completion-maintenance-reading-deadlines.md` for boundaries,
SQL/browser evidence and compatible rollout.

## ADR-0005: Deterministic conflicts return HTTP 409

Status: ACCEPTED 2026-11-28

Canonical commands reject stale versions, expired staged photos and lost
business claims with SQLSTATE PT409. They must not deliberately raise 40001:
real PostgREST browser testing reproduced automatic transaction retries instead
of a completed conflict response. Engine-generated serialization failures
remain 40001. The forward repair preserves exact function signatures, security
properties and grants. See `non-retryable-business-conflicts.md` for the
catalog inventory, primary source and verification evidence.

## ADR-0006: Claim cleanup before deleting staged media

Status: ACCEPTED 2026-11-28

ListingMediaDeletion remains the canonical cleanup queue. Workers use leased,
fenced claim/finish commands; property-photo adoption locks the same queue row.
Raw service-role queue reads/updates/deletes are revoked so an old deployment
cannot ignore a new photo's staging deadline. INSERT remains available for
registration. See `listing-media-cleanup-claims.md` for rollout/rollback
behavior and real two-session acceptance.

## ADR-0001: Supabase-native persistence

Status: ACCEPTED

Decision: PostgreSQL/Supabase is authoritative. Prisma runtime and Prisma-like
full-table emulation are not canonical. Critical multi-row writes use RPCs.

Evidence: package dependencies, migrations and hardening tests.

## ADR-0002: Separate brand from legal organization

Status: ACCEPTED

Decision: FaddeBo is customer-facing; Östgöta El Teknik AB, 559350-5620,
remains the legal party. A brand record belongs to the organization.

Forbidden alternative: replacing the legal name in contracts, invoices,
privacy/controller text or accounting evidence.

## ADR-0003: One-landlord organization boundary

Status: ACCEPTED

Decision: retain organization keys for security and ownership without adding
unnecessary marketplace/SaaS tenant complexity.

## ADR-0004: Owner is superadmin; public signup is applicant-only

Status: ACCEPTED

Decision: only `superadmin` is displayed and treated as the owner account. A
public registration never grants staff privileges. Staff and fastighetsvärd
accounts are created by an authorized server-side flow, and only superadmin may
assign `superadmin` or `org-admin`.

Reason: prevents privilege escalation and keeps account behavior consistent
between login routing, navigation, server permissions and PostgreSQL commands.
