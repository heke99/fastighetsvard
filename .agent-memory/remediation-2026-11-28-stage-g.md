# Stage G – FAD-141 payment source ordering

The payment RPC now stores the source timestamp on the external reference. New payments still accept an omitted timestamp. A strictly newer comparable event can change the payment and allocation atomically. An older event is skipped. A differing payment with an equal or missing source timestamp is sent to reconciliation. A matching versioned replay can establish a timestamp for a legacy payment before a correction. Invoice totals remain owned by invoice snapshots.

Webhook and push clients may supply a timezone-qualified source update timestamp. The payment date is independent. The forward migration must be applied before releasing the app so PostgREST can accept the additional parameter. The optional SQL parameter preserves existing callers during rollout. Run the SQL suite against the exact candidate and confirm service-role-only access before applying the migration to production.
