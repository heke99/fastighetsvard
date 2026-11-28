/** Real two-session claim/adoption races. Disposable loopback database only.
 * Synthetic property/queue rows are removed; immutable audit evidence remains
 * until the isolated test database is discarded. No Storage bytes are created.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { requireLocalDatabaseUrl } from './lib/local-db-url.mjs';

const database = requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
const requireExtra = createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES ?? resolve('node_modules')}/media-race-loader.cjs`);
const { Client } = requireExtra('pg');
const connections = [new Client({ connectionString: database.href }), new Client({ connectionString: database.href }), new Client({ connectionString: database.href })];
const [owner, adopter, worker] = connections;
const propertyId = `media-race-${randomUUID()}`;
const results = [];
let created = false;
try {
  await Promise.all(connections.map(client => client.connect()));
  await Promise.all(connections.map(client => client.query("SET TIME ZONE 'UTC'; SET statement_timeout = '5s'")));
  await Promise.all([adopter, worker].map(async client => {
    await client.query('SET ROLE service_role');
    await client.query("SELECT set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
  }));
  await assert.rejects(worker.query('SELECT 1 FROM public."ListingMediaDeletion" LIMIT 1'), error => error.code === '42501');
  results.push('legacy worker cannot read staged cleanup keys');
  const actor = (await owner.query('SELECT u.id,u."organizationId" FROM public."User" u JOIN public."Brand" b ON b."organizationId"=u."organizationId" AND b."isPrimary" WHERE u."isActive" ORDER BY u.id LIMIT 1')).rows[0];
  assert.ok(actor, 'An active local fixture account with a primary brand is required');
  await owner.query('INSERT INTO public."Property"(id,"organizationId",name,address,city,"updatedAt") VALUES($1,$2,$3,$4,$5,$6)', [propertyId, actor.organizationId, 'Media race fixture', 'Testgatan 1', 'Teststad', '2020-01-01']);
  created = true;
  const version = async () => (await owner.query('SELECT "updatedAt"::text AS version FROM public."Property" WHERE id=$1', [propertyId])).rows[0].version;
  const photoUrl = token => `/api/media/fastighet/${propertyId}/${token}`;
  const storageKey = token => `property-photos/${propertyId}/${token}`;
  const claim = (client, key) => client.query('SELECT * FROM public.claim_listing_media_deletions(1,$1)', [key]);
  const finish = (client, key, token, absent) => client.query('SELECT public.finish_listing_media_deletion($1,$2,$3) AS finished', [key, token, absent]);
  const edit = (client, token, expected) => client.query('SELECT public.edit_listing_record_versioned($1,$2,$3,$4,$5::jsonb) AS result', [actor.organizationId, actor.id, 'property', propertyId, JSON.stringify({ name: 'Media race fixture', address: 'Testgatan 1', city: 'Teststad', publiclyListed: false, expectedUpdatedAt: expected, photoUrl: photoUrl(token) })]);
  const insertStage = async (token, seconds) => (await owner.query('INSERT INTO public."ListingMediaDeletion"("storageKey","notBefore") VALUES($1,clock_timestamp()+make_interval(secs=>$2)) RETURNING "notBefore"', [storageKey(token), seconds])).rows[0].notBefore;
  const waitUntilDue = async expires => delay(Math.max(0, new Date(expires).getTime() - Date.now()) + 35);

  // The old implementation sees this due row through MVCC even though the
  // adopter has deleted it inside an uncommitted transaction. SKIP LOCKED must
  // return no claim; after commit the queue row must remain absent.
  const winningPhoto = randomUUID();
  const expires = await insertStage(winningPhoto, 3);
  await adopter.query('BEGIN');
  await edit(adopter, winningPhoto, await version());
  await waitUntilDue(expires);
  assert.equal((await owner.query('SELECT "storageKey" FROM public."ListingMediaDeletion" WHERE "storageKey"=$1 AND "notBefore"<=clock_timestamp()', [storageKey(winningPhoto)])).rowCount, 1, 'Old MVCC candidate is visible while adoption owns its lock');
  assert.equal((await claim(worker, storageKey(winningPhoto))).rowCount, 0, 'Deletion may not claim a row locked by adoption');
  await adopter.query('COMMIT');
  assert.equal((await claim(worker, storageKey(winningPhoto))).rowCount, 0, 'Committed adoption removes the cleanup intent');
  assert.equal((await owner.query('SELECT "photoUrl" FROM public."Property" WHERE id=$1', [propertyId])).rows[0].photoUrl, photoUrl(winningPhoto));
  results.push('adoption-lock blocks expired MVCC candidate and commit removes cleanup');

  // If adoption rolls back, the same expired stage becomes claimable and can
  // be cleaned. Its attempted property edit and replacement queue also roll back.
  const rolledBackPhoto = randomUUID();
  const rollbackExpiry = await insertStage(rolledBackPhoto, 3);
  await adopter.query('BEGIN');
  await edit(adopter, rolledBackPhoto, await version());
  await waitUntilDue(rollbackExpiry);
  assert.equal((await claim(worker, storageKey(rolledBackPhoto))).rowCount, 0);
  await adopter.query('ROLLBACK');
  const rollbackClaim = (await claim(worker, storageKey(rolledBackPhoto))).rows[0];
  assert.ok(rollbackClaim?.claimToken, 'Rolled-back expired stage remains retryable');
  assert.equal((await finish(worker, rollbackClaim.storageKey, rollbackClaim.claimToken, true)).rows[0].finished, true);
  assert.equal((await owner.query('SELECT "photoUrl" FROM public."Property" WHERE id=$1', [propertyId])).rows[0].photoUrl, photoUrl(winningPhoto));
  results.push('rolled-back adoption releases the stage for cleanup without changing live photo');

  const claimedPhoto = randomUUID();
  await insertStage(claimedPhoto, -1);
  const firstClaim = (await claim(worker, storageKey(claimedPhoto))).rows[0];
  assert.ok(firstClaim?.claimToken);
  await assert.rejects(edit(adopter, claimedPhoto, await version()), error => error.code === 'PT409');
  assert.equal((await owner.query('SELECT "photoUrl" FROM public."Property" WHERE id=$1', [propertyId])).rows[0].photoUrl, photoUrl(winningPhoto));
  results.push('claimed or expired stage cannot be adopted');

  await owner.query('UPDATE public."ListingMediaDeletion" SET "leaseUntil"=clock_timestamp()-interval \'1 second\' WHERE "storageKey"=$1', [storageKey(claimedPhoto)]);
  const parallel = await Promise.all([claim(worker, storageKey(claimedPhoto)), claim(adopter, storageKey(claimedPhoto))]);
  assert.equal(parallel.reduce((sum, result) => sum + result.rowCount, 0), 1, 'One worker wins an expired lease');
  const replacement = parallel.flatMap(result => result.rows)[0];
  assert.notEqual(replacement.claimToken, firstClaim.claimToken);
  assert.equal((await finish(worker, firstClaim.storageKey, firstClaim.claimToken, true)).rows[0].finished, false, 'Stale completion cannot delete a newer lease');
  assert.equal((await finish(worker, firstClaim.storageKey, firstClaim.claimToken, false)).rows[0].finished, false, 'Stale failure cannot release a newer lease');
  assert.equal((await finish(worker, replacement.storageKey, replacement.claimToken, false)).rows[0].finished, true);
  const retained = (await owner.query('SELECT attempts,"claimToken",("notBefore"<=clock_timestamp()) AS due FROM public."ListingMediaDeletion" WHERE "storageKey"=$1', [replacement.storageKey])).rows[0];
  assert.equal(retained.attempts, 1); assert.equal(retained.claimToken, null); assert.equal(retained.due, true);
  const retried = (await claim(worker, replacement.storageKey)).rows[0];
  assert.equal((await finish(worker, retried.storageKey, retried.claimToken, true)).rows[0].finished, true);
  results.push('parallel reclaim has one winner, fences stale acknowledgements and retains failed cleanup');
  console.log(JSON.stringify({ status: 'passed', scenarios: results }, null, 2));
} finally {
  await Promise.allSettled([adopter.query('ROLLBACK'), worker.query('ROLLBACK')]);
  if (created) {
    await owner.query('DELETE FROM public."Property" WHERE id=$1', [propertyId]);
    await owner.query('DELETE FROM public."ListingMediaDeletion" WHERE "storageKey" LIKE $1', [`property-photos/${propertyId}/%`]);
  }
  await Promise.allSettled(connections.map(client => client.end()));
}
