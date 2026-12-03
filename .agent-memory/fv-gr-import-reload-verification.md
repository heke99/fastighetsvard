# FV-GR-121 · Tenant import reload verification

PR #96's browser job 144296468620 confirmed the saved offset of 100 on a
fresh document, then timed out waiting for the hydrated progress panel on
reload. That job did not retain the document status, the two import hydration
markers, or whether the server reported a failed saved-job read. The exact
app tree passed the complete 500-row journey locally before the test change.
There is no established application root cause for the CI timeout.

Playwright routing disables the browser HTTP cache while the route handler is
registered. The test now registers the handler only for its two intentional
request interruptions. The saved-job navigation and warm reload use normal
browser caching. A local Chromium observation found zero of eleven scripts
cached with routing enabled and eleven of eleven cached after removal. The
corrected tenant import reload used twelve of twelve cached scripts and
restored the database offset before another batch could start in four
independent full journeys on the same local build.

On timeout, the test now reports the document HTTP status, path, hydration
markers, whether the saved-job alert appeared, and bounded script failure
metadata. It retains the required hydration, exact offset, zero browser
errors, unique writes, source purge and error report checks.

Resume at `scripts/e2e-import.mjs` with the exact integrated CI head. The
change affects browser verification only.
