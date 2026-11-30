# FAD-196 and FAD-237 — internal transfer coordination

Original scope comes from `Fastighetsvard_huvudplan_alla_fynd_FAD_01-252.md`
(SHA256 `263a34b05262b83c05b44e0161facc2191e0b8bef4c68ec30d634d6a648a3166`),
FAD-196 at line 1387 and FAD-237 at line 1467. FAD-196 requires an actionable
waiting case, both leases, an approved end date, responsible staff, and a
separate traceable/idempotent confirmation after the new lease becomes binding.
FAD-237 concerns the effective application flag, including explicit false and
the canonical current-period fallback, across row, snapshot, audit and receipt.

## Implementation

- CLI-created forward migration `20261130233154_internal_transfer_coordination`.
  Accepting an internally flagged offer atomically queues one
  `InternalTransferCase`. The old lease is not selected automatically and no
  termination is created by offer acceptance, signing, activation, claiming or
  saving a plan.
- Existing accepted offers with a signing/active new lease and no existing
  replacement/termination link receive pending cases. This backfill creates
  new case/audit rows only; it does not rewrite previous audit or alter leases.
  Recovery audit identifies the system and accepted-offer recovery source;
  ordinary acceptance retains the person actor and offer-acceptance source.
- `/admin/omflyttningar` is linked from contracts and terminations. Authorized
  internal staff claim a case, explicitly select a current old lease and save
  the agreed date, then separately confirm the saved plan once the new lease
  is ACTIVE. Cases may be closed without changing either lease. Reassignment
  and every plan/confirmation/cancellation have immutable audit evidence.
- Confirmation locks the case and both contracts in deterministic order,
  checks organization and TENANT/CO_TENANT membership on both, the responsible
  actor, version, current/confirmed periods, the notice minimum, and an existing
  termination. It calls the canonical request and confirmation commands within
  the same transaction, creates the ordinary MoveOutCase, and records the
  reciprocal new-contract/termination links. The old contract remains ACTIVE;
  only ordinary due-date/checklist-controlled move-out can end it. Operational
  unit holds remain authoritative. No signing functions are weakened.
- `COORDINATING` is an intermediate state inside that transaction. The notice
  command permits staff to act for the tenant only for the exact case, actor,
  old/new contracts and approved date in that state. Authenticated users have
  no direct table grants. The old untracked internal-transfer RPC and direct
  tenant requests using transfer flags cannot bypass coordination.
- New read/write RPCs require an active, undeactivated internal user without a
  supplier identity, a non-portal organization role and the appropriate global
  contract permission. Read results expose contract context, masked staff
  names, and eligible lease choices; they do not disclose applicant names.
- `submit_rental_application` validates an explicit boolean and computes one
  effective flag before writing. Explicit false remains false. Only absence
  falls back to ACTIVE plus `rental_period_is_current`, including confirmed or
  completed termination ends. The same value is used in the domain row,
  immutable normalized snapshot, audit and response and is carried into offers.

## Verification and release boundary

Local: typecheck and lint/function-ACL checks passed; 13 focused action/rendering
tests passed. The PostgreSQL SQL and PL/pgSQL parsers accept both the complete
migration and the new transactional regression suite. Parser acceptance is not
database execution.

`verify_internal_transfers.sql` is authored for the isolated database CI gate.
It covers eight flag/period scenarios, invalid values, audit/snapshot/receipt
agreement, ordinary notice preservation, role/org/raw-table boundaries,
claim/plan/confirmation replay and stale versions, the real signing package
and activation chain, pending upgrade recovery, refusal of a competing old
lease, operational holds and the prohibition on premature move-out.

The root continuation adds a focused browser journey in the shared CI runner.
Actual SQL, browser, full build and exact-head CI results must be recorded by
that continuation after execution; they are not claimed passed here. Production
migration application, merge and deployment remain with the root release.
