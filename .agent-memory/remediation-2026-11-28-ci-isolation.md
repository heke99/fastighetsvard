# FAD-146 – isolate CI Supabase instances

Etapp G's E2E job failed before the application started because Supabase could not bind the local SMTP host port. Database and E2E now generate job-specific container names and allocate separate API, database, shadow database, Studio, SMTP and Edge inspector ports. SQL suites use the resulting database URL. The developer configuration remains the source for local defaults.
