# Stage C — local maintenance review 2026-12-20

F07 resets guest permission after address, city, apartment or location type changes. The common-area choice suppresses the question and forces a safe negative value in validation and SQL. F08 applies UTC parsing and Stockholm presentation to the list. F09 adds room and discovery day to the existing permission-checked staff RPC and both case views. F16 explicitly labels shared work at property level.

F12–15 preserve the portal's existing operation key on uncertain replies, resolve receipts by organization, person and operation and read the matching saved case. Only a confirmed conflict offers an explicit new operation with a retained draft. A failed secondary read leaves the existing success and case link intact. Client validation prevents blank submissions and future dates before file preparation. F35 returns from both active and completed orders to validated month, day and page, retaining the ordinary list path for other entries.

Migration 20261221030000 replaces the two existing RPC bodies without changing signatures or existing grants and enables a service-only column read on PortalMaintenanceOperation. Apply after the prior review migrations. No historical consents have been rewritten.

Local evidence includes 174 passing tests across 21 focused files, seven synthetic Chromium scenarios at each of 390 and 1440 pixels, and isolated PGlite checks for guest key normalization, unit choice, legacy nulls, room, discovery day, organization scope and denied staff access. Simulated RPC dependencies and authenticated UI stubs were used. No live uploads, production mutations, CI or external deliveries. The parent run owns aggregate typecheck, lint and build. Next verify actual portal RLS, service read privileges, scoped contractor accounts, lost responses and concurrent retries across the full migration chain in a disposable Supabase environment. Confirm historical consent manually before access.

PR 105 follow-up. Unit tests for date validation isolate receipt reads from the CI service URL and freeze only Date. The dedicated receipt suite still exercises the repository. Hosted database regression passed before this test-only change.
PR 105 guest receipt integration exercises a prior yes then a shared location, asserting absence of the field and false permission on intake and case for both proof lifetimes.
