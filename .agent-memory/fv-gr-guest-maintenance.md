# Guest maintenance

## FV-GR-021 property selection

The ordinary guest case no longer serializes the entire property and unit catalogue into the detail page. Staff search by address and city in stable pages of 20, always limited to the case's organization and brand. Only choosing a property loads its registrable units. The operator must explicitly verify the address/location before saving. The existing locked database command continues validating the case version, organization, brand, unit membership and any master-key permission. Targeted query tests and typecheck cover page bounds and location authorization. The ordinary Chromium test passed on integrated revision 942c62f with a synthetic 20+1 result set, lazy units, a manual confirmation and scoped saved property and unit.

## FV-GR-022 guest replies

The ordinary maintenance admin thread stores guest-visible comments and queue intent in one transaction. The authenticated command verifies role, organization and open guest case, and replays a durable receipt for the same operation and body. Internal notes never enter this flow. The maintenance outbox freezes provider input before sending, rechecks the guest recipient on retry, and distinguishes queued and final mail state on each rendered comment. A real provider is required to mark a guest reply handed over. PostgreSQL with authenticated app claims verifies role and organization denial, replay, changed-body conflict, single shared comment and single outbox row. Targeted worker tests cover escaped rendering, replay after uncertain delivery and recipient changes. The same authenticated Chromium run on 942c62f verified the visible pending reply and exactly one scoped queue row for the synthetic recipient. Real external provider delivery was not run.

## FV-GR-067 rolling deployment of the mail worker

A database-first rollout must leave the two-argument claim RPC on its historical event set. Earlier app workers cannot render newly introduced guest replies or maintenance status mail. The current worker explicitly uses a new three-argument overload that permits these event types. The original signature delegates with the extended set disabled, so that it remains safe if the application is rolled back. PostgreSQL verifies that only the extended worker can claim the synthetic guest reply.
