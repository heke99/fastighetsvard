# FAD-207 – payment review

Payment review contains the source invoice reference and instructions to verify invoice, currency and mapping before retry. Customer and invoice reviews keep required person matching. Payment and contract retries no longer display a disabled selector, and success feedback describes the retry. Rendering tests cover the payment and person-matching forms. A full authenticated workflow with real payment conflicts and provider data still needs acceptance.

FAD-206: list and detail repository tests verify credit origin, both reference types and exclusion of foreign-organization references. API documentation now describes the existing response fields. Live authenticated API acceptance remains open.
