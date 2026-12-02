# Public website language — 2026-12-01

## Requested scope

The user requested clearer wording and a stronger property-owner focus while
retaining the information already on the website. The existing product and
implementation present FaddeBo as one landlord's customer-facing brand.
Source baseline: `db7aa22f1c5d047503e4e8bfacaa3c4f34bf65a9`.

The wording therefore speaks more clearly from the landlord to applicants and
residents. The user's reference to AI was checked against current source:
no implemented AI service was established. This change adds no AI capability
claims and does not turn the public website into a software sales offer.

## Changes

- Home heading: “Din hyresvärd i Östergötland”.
- Preserve Vadstena, Boxholm, Skänninge, homes and commercial premises,
  energy-use focus and personal service.
- Replace internal catalog/publication/notification-queue terminology with
  plain Swedish on the home, property, contact, interest, maintenance,
  residential listing, mixed listing and FAQ pages, plus public form help.
- Keep the empty home catalog explicitly about unadvertised homes, without
  claiming that all homes are occupied.
- Update the existing smoke test's home H1 expectation to the new heading.

## Preserved boundaries

Legal entity, corporate/contact details, opening hours, images, routes,
layout, form names, validation and server behavior are unchanged.
No API, database, Storage, permissions, migrations or email configuration
changes belong to this work. Interest remains distinct from a formal
application/reservation/guaranteed home or queue place.

PR79's maintenance changes remain: no acute-error card on the maintenance
page, no account slogan in the maintenance form, and required Ja/Nej
master-key options with neither preselected. Contact and FAQ emergency
guidance remains. Email confirmation remains described as a separate,
potentially delayed dispatch; saving does not establish email delivery.

## Verification and release continuation

Independent editorial review of all changed files found no semantic,
link, required-field or JSX issue. This is a source review, not runtime proof.
Use the existing CI lint, typecheck, unit, database, security and browser
jobs on the exact PR and merged-main commits. Verify the deployed public
pages and source identity before declaring production complete.

The PR description is the release journal for executed CI, deployment and
page checks; do not create a commit merely to record its own SHA.
No production form submissions or fixture writes are part of copy review.

## Hero photos — 2026-12-02

The home hero displays all four existing photos in a static responsive grid.
The photo credit link remains. The public smoke check expects four photos
without playback or navigation controls.
