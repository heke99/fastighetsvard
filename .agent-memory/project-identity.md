# Project Identity

- Product: FaddeBo
- Legal organization: Östgöta El Teknik AB
- Organization number: 559350-5620
- Purpose: one-landlord property, rental and tenant platform
- Stack: Next.js 15 App Router, React 19, TypeScript strict, Supabase Auth,
  PostgreSQL/RLS/Storage, Vitest, Vercel
- Package manager/runtime contract: npm 10.9.2, Node 22.16.0
- Database migration path: `supabase/migrations`
- App entry: `src/app`
- Domain commands: `src/lib/services` and `src/lib/repositories`
- Hosting target: Vercel; database/Auth/Storage target: Supabase

## Verified deployment identity — 2026-11-28

- Canonical repository: `https://github.com/heke99/fastighetsvard`.
- Production branch: `main`. Current UX continuation: PR #20,
  `ux/portal-foundation-stage-a`.
- Supabase project: `dmigdfbvudzexvdnbvrj` (Fastighetsvard, eu-west-1).
- Vercel project: `prj_sjpYBldmha9nOMe9R6hZrf3FmLAT` (fastighetsvard).
- Existing production domain: `https://www.faddebo.se`; `faddebo.se` redirects
  there. `fastighetsvard.vercel.app` is also an existing verified project alias.
- Preflight confirmed production READY on main
  `34b1d1be975c7f89da989d99a2094aa068dd3333` with 110 migration versions.

These identifiers were read from the connected project services and Git clone,
not inferred from the older archive. See PR #20's release record for the later
UX deployment and final database version set. Do not treat a local build as
proof of hosted rollout or external provider delivery.
