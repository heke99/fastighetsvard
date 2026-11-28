# Local PostgREST pagination protocol compatibility — 2026-11-28

The runtime agent isolated a final out-of-range public pagination failure to the disposable native test stack. Its PostgREST 13.0.8 response returned HTTP 416 with Content-Length: 2 while sending a longer PGRST103 JSON error. The HTTP client therefore saw a truncated body/protocol error. This was observed directly on the PostgREST port, before the local gateway or application handled the response.

The official PostgREST changelog identifies version 14.2 as the first documented fix for truncated PGRST103 responses when an offset exceeds the available rows and Prefer: count=exact is used (PR4455). The official error reference maps PGRST103 to HTTP 416.

Primary sources read during this investigation:

- https://github.com/PostgREST/postgrest/blob/main/CHANGELOG.md — version 14.2 section.
- https://docs.postgrest.org/en/v14/references/errors.html — PGRST103.
- https://api.github.com/repos/PostgREST/postgrest/releases/tags/v14.2 — official release metadata and asset digest, retrieved directly.

For the smallest local runtime change, version 14.2 was selected. The existing local PostgreSQL reports 17.6. The local environment does not configure PGRST_LOG_QUERY or the old JWT_CACHE_MAX_LIFETIME option affected by the 13-to-14 transition.

At the runtime agent's request the official static Linux x86-64 archive was downloaded and checked against its published SHA-256 digest:

- Archive: postgrest-v14.2-linux-static-x86-64.tar.xz, 4,318,504 bytes.
- Published and computed archive SHA-256: 70700ddcb945effea83e4ecf5d2465d61427a0e6b5cc1c0753034f8f0e6a4db1.
- Extracted binary SHA-256: f2a562da4287dac62481a27d64f0a724c311d4fc0323acc376000670a7f77b84.
- Binary path outside the repository: runtime/bin/postgrest-14.2.
- Executed version check: PostgREST 14.2.

The runtime agent subsequently switched the disposable local PostgREST process to the separately verified 14.2 binary. The complete public browser chain then passed: active filter removal, page-99 recovery, catalog-card navigation, mobile menu, keyboard/Escape gallery behavior, floorplan opening and actual image decoding. Application and SQL sources remain unchanged by this infrastructure repair. The PT409 business-conflict migration remains necessary canonical error semantics independently of this upgrade.

## Hosted version preflight

The correct production project's active sessions report only `PostgREST 14.5` for the following read-only query:

```sql
SELECT DISTINCT application_name
FROM pg_stat_activity
WHERE application_name ILIKE '%postgrest%'
ORDER BY application_name;
```

This is observed production session metadata, not a guess from the local stack. Version 14.5 includes the documented 14.2 protocol fix. No hosted key was retrieved and no synthetic production data was created. A positive-count out-of-range request was not forced against production; the empty public catalog alone would not prove that case.

The clean database gate remains 118/118 migrations and 38/38 SQL suites passing. No hosted write, production configuration change or remote CI was performed during this investigation.
