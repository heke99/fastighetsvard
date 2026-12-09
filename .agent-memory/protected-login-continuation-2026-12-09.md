# Protected login continuation — 2026-12-09

The portal, administration and contractor layouts used their respective start
pages as the login continuation, even on requests for specific protected
pages. Middleware now supplies the original path and query to the layouts
through a server-controlled request header. The entry point is in
`src/middleware.ts`, next to `src/app`, and runs only for the three
protected workspaces. The layouts still decide whether
access requires login and enforce their existing role rules. File and API
handlers retain their response contracts.

The Auth CI scenario checks anonymous redirects in all three workspaces and
signs in through the browser as an applicant and an owner. Both browser
scenarios assert that login opens the originally requested page.

Resume at `scripts/e2e-auth.mjs` and the pull request's exact-head CI. After
production promotion, read back a filtered admin URL, a resident portal
route and the contractor calendar as a logged-out visitor.

The accounting registry currently registers only the mock provider. Live
accounting verification needs a selected provider with an actual adapter and
an authorized connection. A live outbound webhook test needs a controlled
HTTPS receiver and a subscription limited to synthetic test traffic.
