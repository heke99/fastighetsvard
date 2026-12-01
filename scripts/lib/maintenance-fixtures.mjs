// Keep synthetic maintenance request numbers in the same sequence as browser
// and API submissions. The CTE is evaluated in the fixture INSERT transaction.
export function maintenanceFixtureNumber(organizationSql) {
  return `WITH maintenance_fixture_number AS (
    INSERT INTO public."Counter" ("organizationId", "key", "value")
    VALUES (${organizationSql}, 'maintenance', 1)
    ON CONFLICT ("organizationId", "key")
    DO UPDATE SET "value" = public."Counter"."value" + 1
    RETURNING "value"
  )`;
}

export async function insertMaintenanceFixture(db, { organizationId, ...fields }) {
  const columns = Object.keys(fields).map(name => `"${name}"`);
  const parameters = Object.values(fields).map((_, index) => `$${index + 2}`);
  const { rows } = await db.query(`
    ${maintenanceFixtureNumber("$1")}
    INSERT INTO public."MaintenanceRequest" ("organizationId", "requestNumber", ${columns.join(", ")})
    SELECT $1, "value", ${parameters.join(", ")} FROM maintenance_fixture_number
    RETURNING *
  `, [organizationId, ...Object.values(fields)]);
  return rows[0];
}
