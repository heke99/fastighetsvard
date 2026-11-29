# Open blockers and evidence boundaries

## Active email delivery, 2026-11-29

Hosted Supabase Auth templates and SMTP settings require Dashboard sign-in or
a suitable Management API credential; the connected database tools do not
expose Auth configuration. The prepared sync command changes only 26 template
fields and verifies a readback. It does not guess or overwrite SMTP credentials.

Resend domain `faddebo.se` was observed in status `failed` in the intended
account. The new portal worker remains disabled until verification succeeds.
No real email has been sent by this task. The HTML gallery uses synthetic
examples. Local browser visual review was unavailable because the cloud
browser could not reach the local preview server; no Gmail/Outlook or actual
inbox rendering certification is claimed.

These are email-specific boundaries; the older UI/UX scope below is historical.

## Current original280 UI/UX delivery

No observed local UI/UX implementation blocker remains after the final277 focused audit and contrast/paint review. All280 derived criteria are locally accepted. Hosted release gates are recorded separately in the canonical PR20 journal after execution. Consult `current-state.md`, `uiux-final-completion.md` and the owner evidence reports for executed results. Do not reopen historical archive/runtime blockers: the Git clone, locked dependencies, real isolated PostgreSQL/Auth/Storage and Chromium production build are available and exercised.

## Explicitly deferred

**Resend sender DNS and actual external email delivery** are deferred by the user. No DNS, sender configuration or real-recipient test is authorized by this UI/UX release. Captured local OTP proves the application/signing path, not external provider delivery.

## Bounded verification

The positive multi-invoice ZIP UI uses a clearly labeled HTTP mock because external invoice-provider PDF access is unavailable from the local environment. Its unit/security/ownership checks are separate from an actual provider transport success. Real private Storage document downloads and all work-photo Storage paths were exercised locally.

Chromium viewport and200% root-text checks are not physical-device, native browser-zoom or all-engine certification. Device camera capture is offered through the native file input; physical camera hardware is not claimed tested. No complete backup/PITR restore is claimed.

The separate FAD001–252 register retains its own unresolved items and missing original criteria; it is not closed by the280 UI/UX titles. Historical blocker descriptions are preserved in `archive/uiux-pre-final-2026-11-28-open-blockers.md` and do not supersede current executed evidence.
