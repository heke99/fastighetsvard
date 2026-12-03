/** Real overlapping PostgreSQL transactions. Run only against a disposable local database. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { requireLocalDatabaseUrl } from './lib/local-db-url.mjs';

const requireExtra = createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES ?? resolve('node_modules')}/concurrency-loader.cjs`);
const { Client } = requireExtra('pg');
const database = requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
const directory = process.env.FADDEBO_E2E_DIR ?? resolve('test-results/ux-e2e');
mkdirSync(directory, { recursive: true });
const prefix = `ux-race-${randomUUID()}`;
const org = prefix, property = `${prefix}-property`, person = `${prefix}-person`, secondPerson = `${prefix}-second`;
const observer = new Client({ connectionString: database.href });
await observer.connect();
await observer.query("SET TIME ZONE 'UTC'");
const results = [];
const selected = new Set(process.argv.slice(2));

async function connection() {
  const client = new Client({ connectionString: database.href });
  await client.connect();
  await client.query("SET TIME ZONE 'UTC'; SET statement_timeout='15s'");
  await client.query('BEGIN');
  await client.query('SET LOCAL ROLE service_role');
  await client.query("SELECT set_config('request.jwt.claim.role','service_role',true), set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)");
  return client;
}

/** Hold A's uncommitted business change while B contends for the same resource. */
async function contend(firstCommand, secondCommand, block = true) {
  const first = await connection(), second = await connection();
  try {
    const firstResult = await first.query(firstCommand);
    let settled = false;
    const secondPromise = second.query(secondCommand).then(value => ({ ok: true, value }), error => ({ ok: false, code: error.code, message: error.message })).finally(() => { settled = true; });
    if (block) {
      const deadline = Date.now() + 5000;
      let observedLock = false;
      while (Date.now() < deadline && !settled) {
        const state = await observer.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [second.processID]);
        if (state.rows[0]?.wait_event_type === 'Lock') { observedLock = true; break; }
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.ok(observedLock, 'Second transaction actually waited for the uncommitted first transaction');
    }
    // The first transaction remains open when SKIP LOCKED is exercised.
    const skipped = block ? null : await secondPromise;
    await first.query('COMMIT');
    const secondResult = skipped ?? await secondPromise;
    await second.query(secondResult.ok ? 'COMMIT' : 'ROLLBACK');
    return { first: firstResult, second: secondResult };
  } finally {
    await first.query('ROLLBACK').catch(() => {}); await second.query('ROLLBACK').catch(() => {});
    await first.end(); await second.end();
  }
}
const command = (text, values = []) => ({ text, values });
const value = result => result.rows[0]?.result;
async function scenario(name, run) {
  if (selected.size && !selected.has(name)) return;
  const started = Date.now();
  try { await run(); results.push({ name, result: 'PASS', ms: Date.now() - started }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, result: 'FAIL', error: String(error.message).slice(0,1000), ms: Date.now() - started }); console.log(`FAIL ${name}: ${String(error.message).slice(0,1000)}`); }
  writeFileSync(`${directory}/concurrency-results.json`, JSON.stringify({ fixturePrefix: prefix, results }, null, 2));
}

try {
  await observer.query('INSERT INTO public."Organization" (id,name,"legalName") VALUES ($1,$2,$2)', [org, 'Synthetic concurrency verification']);
  await observer.query('INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES ($1,$2,$1,$2,true)', [org, 'Synthetic concurrency verification']);
  await observer.query('INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES ($1,$2,$3,$3,$3)', [property,org,'Synthetic']);
  await observer.query('INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES ($1,$3,\'Synthetic\',\'First\'),($2,$3,\'Synthetic\',\'Second\')', [person,secondPerson,org]);
  const authUserId = randomUUID();
  await observer.query('INSERT INTO auth.users (id,email) VALUES ($1,$2)', [authUserId,`${prefix}@example.invalid`]);
  await observer.query('INSERT INTO public."User" (id,"authUserId","organizationId",email,"isActive") VALUES ($1,$2,$3,$4,true)', [`${prefix}-actor`,authUserId,org,`${prefix}@example.invalid`]);
  for (const name of ['application','application-reentry','viewing','offer','activation','version','create']) {
    await observer.query('INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent,"availableFrom") VALUES ($1,$2,$3,$4,\'APARTMENT\',\'PUBLISHED\',\'Synthetic\',\'Synthetic\',5000,CURRENT_DATE)', [`${prefix}-${name}-unit`,org,property,name]);
    if (['application','application-reentry','viewing','offer'].includes(name)) {
      await observer.query('INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent) VALUES ($1,$2,$3,\'Synthetic listing\',$1,\'Synthetic verification listing\',\'RENTAL\',\'PUBLISHED\',5000)', [`${prefix}-${name}-listing`,org,`${prefix}-${name}-unit`]);
    }
  }
  await observer.query("SELECT set_config('request.jwt.claim.role','service_role',false),set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");

  await scenario('application-duplicate-parallel', async () => {
    const listing = `${prefix}-application-listing`;
    const { first, second } = await contend(
      command('SELECT public.submit_rental_application($1,$2,\'{}\',$3,$3) AS result',[listing,person,`${prefix}-app-a`]),
      command('SELECT public.submit_rental_application($1,$2,\'{}\',$3,$3) AS result',[listing,person,`${prefix}-app-b`]),
    );
    assert.ok(value(first).applicationId); assert.equal(second.ok,false); assert.equal(second.code,'23505'); assert.match(second.message,/active_application_exists/);
    const rows = await observer.query('SELECT id FROM public."Application" WHERE "listingId"=$1 AND "mainApplicantPersonId"=$2',[listing,person]);
    assert.equal(rows.rowCount,1);
  });

  await scenario('application-reentry-parallel', async () => {
    const listing = `${prefix}-application-reentry-listing`;
    const relisting = `${prefix}-application-reentry-relisting`;
    const unit = `${prefix}-application-reentry-unit`;
    await observer.query(`
      INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
      VALUES ($1,$2,$3,'Synthetic relisting',$1,'Synthetic verification listing','RENTAL','PUBLISHED',5000)
    `, [relisting, org, unit]);
    const submit = (target, applicant) => command(
      'SELECT public.submit_rental_application($1,$2,\'{}\',$3,$3) AS result',
      [target, applicant, target],
    );
    for (const [applicant, submitFirst] of [[person, true], [secondPerson, false]]) {
      const { applicationId } = value(await observer.query(submit(listing, applicant)));
      await observer.query('UPDATE public."Application" SET status=\'NOT_QUALIFIED\' WHERE id=$1', [applicationId]);
      const reopen = command(
        "SELECT public.change_application_status($1,'NOT_QUALIFIED','UNDER_REVIEW',NULL) AS result",
        [applicationId],
      );
      const reapply = submit(relisting, applicant);
      const { first, second } = await contend(submitFirst ? reapply : reopen, submitFirst ? reopen : reapply);
      assert.equal(second.ok, false);
      assert.equal(second.code, submitFirst ? 'PT409' : '23505');
      assert.equal(second.message, submitFirst ? 'application_reopen_conflict' : 'active_application_exists');
      if (submitFirst) {
        assert.deepEqual(value(await observer.query(reapply)), value(first));
      } else {
        assert.equal(value(first).status, 'UNDER_REVIEW');
      }
    }
  });

  await scenario('viewing-capacity-parallel', async () => {
    const viewing = `${prefix}-viewing`;
    await observer.query('INSERT INTO public."Viewing" (id,"organizationId","listingId","startsAt","endsAt","maxAttendees") VALUES ($1,$2,$3,LOCALTIMESTAMP+interval \'1 day\',LOCALTIMESTAMP+interval \'25 hours\',1)',[viewing,org,`${prefix}-viewing-listing`]);
    const { first, second } = await contend(command('SELECT public.create_viewing_booking($1,$2) AS result',[viewing,person]),command('SELECT public.create_viewing_booking($1,$2) AS result',[viewing,secondPerson]));
    assert.equal(value(first).status,'BOOKED'); assert.equal(second.ok,true); assert.equal(value(second.value).status,'WAITLISTED');
    const rows=await observer.query('SELECT status,count(*)::int AS count FROM public."ViewingAttendee" WHERE "viewingId"=$1 GROUP BY status',[viewing]);
    assert.deepEqual(Object.fromEntries(rows.rows.map(row=>[row.status,row.count])),{BOOKED:1,WAITLISTED:1});
  });

  await scenario('offer-acceptance-parallel', async () => {
    const listing = `${prefix}-offer-listing`;
    const offers = [];
    for (const [index, applicant] of [person,secondPerson].entries()) {
      const application = value(await observer.query('SELECT public.submit_rental_application($1,$2,\'{}\',$3,$3) AS result',[listing,applicant,`${prefix}-offer-app-${index}`])).applicationId;
      await observer.query('UPDATE public."Application" SET status=\'UNDER_REVIEW\' WHERE id=$1',[application]);
      offers.push(value(await observer.query('SELECT public.send_rental_offer($1,(LOCALTIMESTAMP+interval \'1 day\')::timestamp) AS result',[application])).offerId);
    }
    const { first, second } = await contend(command('SELECT public.accept_rental_offer($1,$2,NULL,$3,$3) AS result',[offers[0],person,`${prefix}-offer-a`]),command('SELECT public.accept_rental_offer($1,$2,NULL,$3,$3) AS result',[offers[1],secondPerson,`${prefix}-offer-b`]));
    assert.ok(value(first).contractId); assert.equal(second.ok,false); assert.match(second.message,/offer_not_open|unit_already_reserved/);
    const reservations=await observer.query('SELECT id FROM public."Reservation" WHERE "unitId"=$1 AND status=\'ACTIVE\'',[`${prefix}-offer-unit`]);
    const contracts=await observer.query('SELECT id FROM public."Contract" WHERE "unitId"=$1',[`${prefix}-offer-unit`]);
    assert.equal(reservations.rowCount,1); assert.equal(contracts.rowCount,1);
  });

  await scenario('contract-version-parallel', async () => {
    const contract = `${prefix}-version-contract`;
    await observer.query('INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber","startDate",status,rent) VALUES ($1,$2,$3,$1,CURRENT_DATE,\'DRAFT\',5000)',[contract,org,`${prefix}-version-unit`]);
    const { rows:[current] }=await observer.query('SELECT version FROM public."Contract" WHERE id=$1',[contract]);
    const { first, second } = await contend(command('SELECT public.create_contract_version($1,\'{"source":"a"}\',$2,$3) AS result',[contract,'a'.repeat(64),current.version]),command('SELECT public.create_contract_version($1,\'{"source":"b"}\',$2,$3) AS result',[contract,'b'.repeat(64),current.version]));
    assert.equal(value(first).versionNumber,1); assert.equal(second.ok,false); assert.equal(second.code,'PT409');
    const rows=await observer.query('SELECT content FROM public."ContractVersion" WHERE "contractId"=$1',[contract]);
    assert.equal(rows.rowCount,1); assert.equal(rows.rows[0].content.source,'a');
  });

  await scenario('contract-activation-replay-parallel', async () => {
    const contract=`${prefix}-activation-contract`,version=`${prefix}-activation-version`,party=`${prefix}-activation-party`,session=`${prefix}-activation-session`,hash='c'.repeat(64),finalHash='d'.repeat(64),key=`${org}/${contract}/final.pdf`;
    await observer.query('INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber","startDate",status,rent,"landlordCountersignedAt","finalDocumentHash","finalPdfStorageKey") VALUES ($1,$2,$3,$1,CURRENT_DATE,\'SIGNED\',5000,LOCALTIMESTAMP,$4,$5)',[contract,org,`${prefix}-activation-unit`,finalHash,key]);
    await observer.query('INSERT INTO public."ContractVersion" (id,"contractId","versionNumber",content,"documentHash","lockedAt","finalPdfHash","finalPdfStorageKey") VALUES ($1,$2,1,\'{}\',$3,LOCALTIMESTAMP,$4,$5)',[version,contract,hash,finalHash,key]);
    await observer.query('INSERT INTO public."ContractParty" (id,"contractId","personId",role,"requiredSignature","signedAt") VALUES ($1,$2,$3,\'TENANT\',true,LOCALTIMESTAMP)',[party,contract,person]);
    await observer.query('INSERT INTO public."SigningSession" (id,"organizationId","contractId","contractVersionId",status,"expiresAt") VALUES ($1,$2,$3,$4,\'COMPLETED\',LOCALTIMESTAMP+interval \'1 day\')',[session,org,contract,version]);
    await observer.query('INSERT INTO public."ContractSignature" ("organizationId","signingSessionId","contractId","contractVersionId","contractPartyId","personId","documentHash","authenticationMethod") VALUES ($1,$2,$3,$4,$5,$6,$7,\'synthetic_test\')',[org,session,contract,version,party,person,hash]);
    await observer.query('INSERT INTO public."EvidenceReport" ("organizationId","contractId","contractVersionId","documentHash","finalPdfHash",report) VALUES ($1,$2,$3,$4,$5,\'{"synthetic":true}\')',[org,contract,version,hash,finalHash]);
    const call=command('SELECT public.activate_signed_contract($1,$2,$3) AS result',[contract,`${prefix}-activation`,'same-request']);
    const { first, second }=await contend(call,call);
    assert.equal(second.ok,true); assert.deepEqual(value(second.value),value(first));
    const rows=await observer.query('SELECT status FROM public."Contract" WHERE id=$1',[contract]);assert.equal(rows.rows[0].status,'ACTIVE');
    const changes=await observer.query('SELECT id FROM public."ContractStatusEvent" WHERE "contractId"=$1 AND "toStatus"=\'ACTIVE\'',[contract]);assert.equal(changes.rowCount,1);
    const moveIns=await observer.query('SELECT id FROM public."MoveInCase" WHERE "contractId"=$1',[contract]);assert.equal(moveIns.rowCount,1);
  });

  await scenario('worker-claim-skip-locked-parallel', async () => {
    const ids=[`${prefix}-job-a`,`${prefix}-job-b`];
    for (const id of ids) await observer.query('INSERT INTO public."OutboxEvent" (id,"organizationId","eventType","aggregateType","aggregateId",payload,"idempotencyKey","createdAt") VALUES ($1,$2,\'synthetic.verification\',\'test\',$1,\'{}\',$1,\'1900-01-01\')',[id,org]);
    const { first, second }=await contend(command('SELECT * FROM public.claim_outbox_jobs($1,1,60)',[`${prefix}-worker-a`]),command('SELECT * FROM public.claim_outbox_jobs($1,1,60)',[`${prefix}-worker-b`]),false);
    assert.equal(second.ok,true);assert.equal(first.rowCount,1);assert.equal(second.value.rowCount,1);assert.notEqual(first.rows[0].id,second.value.rows[0].id);
    assert.deepEqual(new Set([first.rows[0].id,second.value.rows[0].id]),new Set(ids));
    assert.equal(first.rows[0].claimedBy,`${prefix}-worker-a`);assert.equal(second.value.rows[0].claimedBy,`${prefix}-worker-b`);
  });

  await scenario('operation-idempotency-parallel', async () => {
    const call=command('SELECT * FROM public.claim_idempotent_operation($1,\'user\',$2,\'synthetic_concurrent\',$3,\'same-hash\',120)',[org,`${prefix}-actor`,`${prefix}-idempotency`]);
    const { first, second }=await contend(call,call);
    assert.equal(first.rowCount,1);assert.equal(first.rows[0].isReplay,false);assert.equal(second.ok,false);assert.match(second.message,/operation_already_processing/);
    const rows=await observer.query('SELECT id FROM public."OperationIdempotency" WHERE "organizationId"=$1 AND operation=\'synthetic_concurrent\'',[org]);assert.equal(rows.rowCount,1);
  });

  await scenario('listing-creation-replay-parallel', async () => {
    const operation = randomUUID();
    const values = { title: 'Concurrent recovered listing', description: 'Synthetic concurrent listing creation verification.', category: 'RENTAL', rent: null, price: null, moveInDate: null, applicationDeadline: null, contactName: null, contactEmail: null, contactPhone: null, featured: false };
    const args=[org,`${prefix}-actor`,operation,`${prefix}-create-unit`,`${prefix}-created-listing`,values];
    const sql='SELECT public.create_admin_listing_once($1,$2,$3,$4,$5,$6) AS result';
    const {first,second}=await contend(command(sql,args),command(sql,[...args.slice(0,4),`${prefix}-different-slug-candidate`,values]));
    assert.equal(second.ok,true);assert.deepEqual(value(second.value),value(first));
    const listings=await observer.query('SELECT id,slug FROM public."Listing" WHERE "organizationId"=$1 AND "unitId"=$2',[org,`${prefix}-create-unit`]);
    assert.equal(listings.rowCount,1);assert.equal(listings.rows[0].slug,`${prefix}-created-listing`);
    await assert.rejects(observer.query(sql,[...args.slice(0,5),{...values,title:'Changed intention'}]),error=>error.code==='23505'&&/idempotency_key_reused_with_different_request/.test(error.message));
    assert.equal((await observer.query('SELECT id FROM public."Listing" WHERE "organizationId"=$1 AND "unitId"=$2',[org,`${prefix}-create-unit`])).rowCount,1);
  });
} finally {
  await observer.end();
}
console.log(`${results.filter(result=>result.result==='PASS').length}/${results.length} concurrent transaction scenarios passed`);
if (results.some(result=>result.result!=='PASS')) process.exitCode=1;
