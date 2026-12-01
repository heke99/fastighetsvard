# FAD-146 enforcement checkpoint — 2026-12-01

Read-only inspection at main `544048122338583074f66e40482dfd140e3d9a6b`:

- `GET /repos/heke99/fastighetsvard/branches/main` returned `protected: false`,
  `protection.enabled: false`, enforcement `off`, empty required contexts/checks.
- `GET /repos/heke99/fastighetsvard/rulesets?includes_parents=true` returned `[]`.
- `GET /repos/heke99/fastighetsvard/branches/main/protection` returned HTTP 403
  `Resource not accessible by integration`.
- Available connector supports ruleset/protection GET only and explicitly
  excludes repository administration. No setting writes or credential workarounds
  were attempted.
- `.github/workflows/ci.yml` defines independent `security`, `verify`, `database`
  jobs, E2E after the database, and isolated local Supabase reset/SQL suites.
- Exact PR68 head `ace7d39afe39ebf110e94421606d76d84bee9a21` check runs identify
  all four expected jobs as GitHub Actions app ID `15368`.

Prepared `.github/main-release-ruleset.json` and `docs/RELEASE_RULESET.md` for a
single reviewed administrator action. These files are a proposed configuration,
not evidence of enforced branch protection. The API requires Administration write.
The original close criteria also require intentional-red merge/promotion
blocking, an exact-green delivery and a performed rollback drill.

## Executed rollback and current access boundary

PR68/main f36ec8aaf295ee46ac2946fed553098cec3dde53 passed all four main jobs
in46539247986 and was promoted to dpl_nbAwAfhWpwbsZRq15zDQwGivE39m.
The controlled Vercel rollback used `request_rollback` to prior PR67/main
544048122338583074f66e40482dfd140e3d9a6b,
dpl_Aqo1HFQSE75Rkrvvi2irRgcEbo3u, after rechecking its all-green main CI.
All three production aliases and home/catalog/admin-login smoke matched PR67.
PR68 was then promoted again; all three aliases and home/login matched PR68.
This was an application rollback before the two completion schema migrations,
not a database restore or a claim that arbitrary old builds support new schema.

The API accepted autoAssignCustomDomains=false after restoration. The project
read model omits that field, so literal config readback is not claimed. The
later PR69 production candidate remained staged on its branch alias while main
CI ran; its failed E2E was not bypassed. Staging is not an enforced CI gate.

Browser fallback reached the actual GitHub rules and Vercel project settings
sign-in pages. Neither browser is signed in. No credential workaround was used.
Required verification: administrator login, activation/readback of the no-bypass
main ruleset and Vercel checks, then an intentionally red PR blocked from merge
and an effectively blocked production promotion. The exact-green PR68 delivery
and performed rollback are recorded above; the remaining proof is not implied.
FAD-146 remains partial. Do not equate manual release checks with a server gate.
