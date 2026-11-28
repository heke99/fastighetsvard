# Settings and public UX completion — 2026-11-28

## Scope

Follow-on M/N work, authorized after E/K. Kept existing RBAC, canonical mutations, public catalog rules, branding/contact/legal content, and shared global layout/CSS. This is grouped UX evidence, not an assertion that the unavailable detailed UX-001–280 list is fully closed.

## Settings

- `/admin/installningar` is a permissions-filtered overview of user access, roles, contractors, integrations, API keys, webhooks and audit. Destinations are shown only with their existing read permission. Parent owns navigation integration.
- `/admin/anvandare` separates paged/searchable users from focused `?anvandare=<id>`, `?vy=ny`, `?vy=roller` and `?vy=ny-roll` views. Existing assignment/deactivation/create-role permissions are unchanged. System and property-scoped staff roles remain distinct from applicant/tenant person roles.
- Role selection begins with an explicit empty choice and explains the selected role. A canonical permission picker replaces raw comma entry; wildcard permission is exposed only for the same owner role the server already requires. No permissions are auto-granted.
- The authorized narrow `listAdminUsersAndRoles` extension preserves its old users/roles shape with optional search/page/userId/active filters and an exact total. Relation hydration and all-role paging remain intact. User email search excludes protected or unverifiable linked Person records; both organization and unprotected predicates apply to the joined person. Missing/protected linked people also have their email masked on list hydration. No misleading global role counts are displayed.
- `/admin/api-nycklar` separates list/detail/create, filters name and actual validity, scopes all reads to the current organization, and never selects keyHash. Scope labels explain read/write capabilities. Creation uses the canonical action, preserves form data on errors, requires a scope selection, and replaces the form with a one-time secret receipt/copy action on success. Revocation requires a named confirmation and uses the existing mutation with pending/error feedback.
- Out-of-range user/key pages recover to the first page with retained filters and a scoped exact-count fallback on PGRST103.

## Public website

- Search displays removable normalized filter chips; removing one preserves other filters and sorting while resetting paging. Selected extra filters open their panel. Unknown-but-selected cities remain visible in the dropdown. Housing floor filtering is editable; the unsupported/ignored parking area input is removed.
- Filter/no-record/out-of-range results have distinct messages and direct recovery actions. Reversed amount ranges receive an explanatory message. Page parameters accept bounded positive integers; sort and filter targets wrap on mobile.
- Header links have touch-sized targets; same-page mobile navigation closes the menu and restores focus. Active navigation matches route boundaries.
- Public photos and floorplans have accessible enlargement dialogs with named buttons, native Escape/focus handling, previous/next image controls, original-image fallback, and responsive sizing. Mobile listing calls to action now show the actual application deadline. Commercial and parking area labels match their category.
- Existing published_listing_catalog already excludes expired/deadline-passed listings; this work did not invent a second eligibility rule or duplicate application state handling.

## Verification

Local final checks (2026-11-28): typecheck clean; 9 targeted test files, 68/68 passing; lint/hardening/grants checks pass. New settings tests cover permission filtering, deliberate role selection, API key scope/projection and org isolation, confirmation/error handling, user pagination and protected-person masking. Public tests render filter removal, empty/out-of-range recovery, category-specific controls, editable floor/range feedback and named image-dialog controls.

Runtime verification agent reported the exact new filtered User PostgREST query PASS (`error=null`, exact count present) after fixing a transient synthetic-fixture organization mismatch. Remaining full browser steps (including image modal controls/mobile menu, API validity filters, supplier embedded counts) are part of the shared final runtime report. No build/production/remote CI result is asserted by this checkpoint. No commit, push, deployment or remote CI was initiated.

## Final integration checkpoint

Parent reported source-freeze acceptance after all six new SQL suites and the photo-claim race 5/5 passed. The collected unit suite passed 516 tests, with clean types and lint/grants. This unit is frozen; the parent/runtime agent owns the remaining local CORS/browser upload acceptance and final release verdict. See listing-media-cleanup-claims.md for the additional D cleanup concurrency and mixed-version ACL correction performed after this UX work.
