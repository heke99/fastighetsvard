# FAD ABC – continuation 2026-11-30

PR50 head d6302cfdc2d71640c03c186ca603124e2516a4f1 CI 46413164679 succeeded (all four jobs), merged as f96544683d8c13828011f6e1ff4d9c63ea73ed6b; Vercel production-target build dpl_49JC7kXzT58rpCwa8L9SykfFvv6x READY. Alias promotion and exact-main CI are tracked separately; do not infer domain assignment from READY.

Original source index added for all 252 IDs, with recovered original report for 201 and explicit plan rows for 134. Earlier reports are kept private; missing later criteria are marked explicitly.

Production read-only checks: zero public tables without RLS, unvalidated foreign keys, invalid indexes, duplicate active reservations per unit, cross-organization reservation/unit, contract/unit and role/user links. This does not establish all possible integrity conditions. No production rows were modified.

FAD-155: align UI and server preflight with existing database role delegation, before the invitation is sent. Original SQL regression uses an unconfirmed managed staff invite; confirmed self-service fixture caused user_already_exists on first PR51 CI, so corrected test setup. FAD-137: test actual public listing reopening after controlled partial-signing closure and preserving a manual block. Both require successful revised CI; no claim of final acceptance yet.

FAD-146: current main still unprotected; no branch protection write tool exposed. No blanket changes to catalog view grants, no DNS change. Local clone not available; CI runs real isolated Supabase. Continue after checking exact revised PR CI and production alias.
