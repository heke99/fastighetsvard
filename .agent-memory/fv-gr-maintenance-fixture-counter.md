# FV-GR-078 acceptance fixture request numbers

A repeated local operational recovery run inserted the aged retention
fixture as max request number plus one. The canonical organization counter
did not advance. The next real guest submission tried to reuse the fixture's
number and PostgreSQL rejected it with 23505.

The disposable maintenance fixture helper now uses the canonical
`Counter(organizationId, 'maintenance')` upsert as a CTE of the same insert.
Every fixture previously using MAX plus one, and the auth attachment fixture
previously using a fixed request number, now uses this sequence.
Node syntax checks passed. PostgreSQL prepared and planned both parameterized
and literal fixture forms in read-only transactions, showing the unique
counter index and the insert's dependence on the allocated value. The shared
disposable database was left untouched by this verification.
