# FAD-247 / FAD-248 — signing PDF and complete immutable package

## Scope and release state

Implemented on the shared `fix/fad-completion-20261130` branch after main
`104127b997b18e5a54dcd7a3ec331b2acfe84e6d`. These changes are **not yet production
verified**. Local unit/static checks below have run; the new real PostgreSQL,
Storage, concurrent server-action and Playwright scenarios must pass CI before
these findings are marked verified or closed. Original source material remains
outside this public repository; this note records implementation and evidence.

The preceding PR52 release is independently verified: main CI run
`46419795492` passed verify/database/security/e2e, and exact-SHA production build
`dpl_6GSYdFUX1aUHEaBcvaN2myW3gXyq` was promoted. Both `www.faddebo.se` and
`faddebo.se` resolved to that deployment on readback. Fifteen anonymous route
checks passed (public pages, login redirects and protected API responses).

## PDF validation before any upload

`src/lib/signing-pdf.ts` starts `scripts/validate-signing-pdf.mjs` as an isolated
Node child process. PDF.js is pinned to `6.5.438` and uses its official legacy
build for the project's Node 22.16.0 runtime. The child receives PDF bytes on
stdin and no application environment or secrets. Node permission mode restricts
filesystem reads to the parser and PDF.js package; no child processes, native
addons or workers are authorized. It does not instantiate a viewer, canvas or
scripting manager. Auxiliary fetch is disabled and document/page JavaScript and
XFA are rejected as data.

Limits: 4 MiB for the complete upload package, at most five files, sequential
parsing, eight-second timeout per file, 128 MiB old-space plus 8 MiB semi-space,
16 KiB child output, at most 100 pages, bounded page dimensions and image area,
and at most 200,000 parsed operators. The heap limit is a V8 limit, not an OS RSS
quota. The parser requires a valid PDF envelope, a real page tree and nonempty
parsed page content; encryption, wrong MIME, malformed/truncated data, empty
documents and active JavaScript are rejected. Every file is parsed before the
first upload or mutating RPC. Error text identifies the file. Existing versions
and sessions therefore survive an invalid replacement.

All fresh uploaded sources are read back and SHA-256 checked before publishing
the immutable manifest. Source and archive reads use the installed Supabase
SDK's `download().asStream()` with a ten-second abort signal. They cancel as soon
as the remaining package byte budget or expected archive size is exceeded,
before buffering an oversized object. A cancellation regression test verifies
that an unbounded source stream stops at the package limit. Random keys and
`upsert: false` remain mandatory.
Next's output tracing explicitly includes the child script, PDF.js package
metadata, legacy parser and legacy worker for the signing page/action function.
The integrated build's NFT manifest must retain those files.

Dependency review used the official PDF.js release history/API/security advisory:

- https://github.com/mozilla/pdf.js/releases
- https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html
- https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j

The advisory's affected viewer scripting path is not used; the pinned release
also postdates its fix. `sharp: 0.35.5` was added explicitly in the same package
change for the separately owned media work. Playwright dependency/CI browser
installation is owned by the integrating agent.

## Atomic complete-package finalization

`finalizeSigningSource` verifies the exact latest version, bounded-downloads and
hashes **every** source, then parses every PDF before writing any archive file.
It writes deterministic immutable archive keys for the main PDF and all
attachments, always reads them back, and checks their bytes. Lost upload replies
and duplicate submissions reuse matching files without overwriting them.

Forward migration `20261130133714_signing_package_attestation.sql` was created by
Supabase CLI 2.109.1 (`supabase migration new signing_package_attestation`) and
then populated with the reviewed SQL. CLI reported the new file, followed by an
analytics shutdown timeout; file creation itself succeeded. It adds:

- An immutable, service-only `ContractSigningPackage` receipt binding the exact
  version/hash/source manifest to every archive object ID, path, size and hash.
- A service-only preparation RPC which locks the contract, rejects stale or
  incomplete manifests and records a repeatable receipt.
- A Storage trigger preventing replacement/deletion of published source objects
  and all signed-contract archive objects. Access/update timestamp refreshes are
  allowed only when all other object fields remain identical.
- An updated authenticated finalize RPC retaining organization and
  `contracts:approve` authorization plus the tenant-self-countersign rejection.
  It requires the matching receipt and complete archive set under the contract
  lock, then writes countersignature metadata, one evidence report and one
  downloadable Document per file atomically. Repeated/concurrent completion of
  the same verified version returns a successful replay without duplicate rows.

The tenant portal keeps its existing contract-party authorization and adds a
private, no-store proof download. The report includes the complete verified file
manifest and signatures. The existing document route serves every archived
attachment as well as the main PDF. No staff/property permission is broadened.

Existing finalized contracts are not rewritten. During rollout, an older app
attempting a new finalization without a receipt fails closed; the new app can
verify an existing primary archive, add the missing immutable attachments and
finish. No provider sends or real business data were used for these fixtures.

## Executed local verification — 2026-11-30

- `vitest run tests/contract-signing-source.test.ts tests/contract-signing-package.test.ts tests/admin-signing-review.test.ts tests/ux-portal-rendering.test.ts`:
  **40 tests passed** (4 files). These execute the real isolated PDF parser and
  use mocked repository/Storage calls for the package orchestration tests.
- Parser cases include a real one-page PDF, invalid header/EOF/structure, zero
  pages, blank content, active JavaScript, a synthetic AES-encrypted PDF, wrong
  MIME and the package size bound. Invalid packages do not reach storage/RPCs.
- Package cases cover one through five files, missing/wrong-hash sources,
  unreadable attachments, corrupt archive readback, attestation failure, stale
  versions and retry after a lost final reply.
- `node --check scripts/e2e-signing-package.mjs`: passed.
- `npm run typecheck`: passed.
- `npm run lint`: passed (137 canonical migrations; 97 statically discovered RPC
  names at this checkpoint, including concurrent agents' work).

## Required CI/runtime verification — added, not yet executed here

`verify_contract_signing_source.sql` exercises the receipt gate, service-only
attestation, incomplete/wrong-hash manifests, immutable source/archive metadata,
idempotent completion, complete evidence/documents and activation. Its existing
partial-signing and reservation tests are preserved.

`scripts/e2e-signing-package.mjs`, called by `e2e-auth.mjs`, uses the disposable
loopback Supabase/Next environment to exercise actual multipart publication,
invalid replacement, one to four attachments, parallel countersign server
actions, exact database outcomes, complete private downloads/proof, and corrupt
historical manifest rejection. It tests real Storage update/delete rejection and
then verifies the original bytes remain intact; metadata-only SQL tests are not
sufficient proof of Storage byte immutability. Signature rows are created by the
canonical service command as fixture setup; the surrounding existing E2E suite
covers the OTP/signature user flow.

Playwright runs at 375 and 1440 pixels. It submits an invalid replacement and
checks visible file-specific feedback plus the preserved old source link. It
opens the tenant contract page, confirms the saved signature, downloads the main
PDF and four attachments through the visible links, compares exact bytes, and
downloads/inspects the proof. It checks page errors and horizontal overflow.
These checks verify the browser download flow; PDF readability is established
by the real parser, rather than by inspecting Chrome's internal PDF viewer.

Release gates remaining: real migration/SQL suite, Storage mutation preservation,
parallel actions and both browser widths in CI; successful production build
including parser tracing; exact-commit deployment and smoke. Do not convert the
added test scenarios into a claim that they already ran.
