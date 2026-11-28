# Stage I – FAD-144 and FAD-147

Upgrade Zod to 4.6.7 and adapt record schemas, validation types and consent messages. Upgrade Sharp within the range declared by Next.js 15.5.29 and resolve both Next and Tailwind to PostCSS 8.5.34. Production npm audit reports zero findings for this lockfile. Keep the scoped PostCSS override aligned with the direct dependency.

CI now creates two synthetic confirmed users in an isolated local database, signs in through Supabase Auth, and checks HTTP access to the applicant portal and the owner dashboard. The owner is provisioned through the canonical bootstrap RPC. It tests anonymous redirects, role separation and logout. The acceptance script accepts only loopback endpoints. Browser interaction, registration mail delivery, tenancy, signing and other full journeys are outside this check. Resume from the CI E2E job and then the unverified acceptance entries in the FAD status register.

The first CI run exposed absent service-role table reads on new Supabase installations. The forward migration grants only server-side SELECT for account and invoice reads. The SQL suite exercises these queries as service_role, and the E2E fixture uses the bootstrap RPC for privileged account setup.

Logout returns a relative same-origin Location header. This keeps the browser on the host that served the session even when Next.js reports an internal hostname.
