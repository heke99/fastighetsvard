import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

/** Real database and browser proof of large admin queues, local fixtures only. */
export async function verifyLargeAdminQueues({ app, admin, createAccount, runFixtureSql }) {
  const origin=new URL(app); assert.equal(origin.protocol,"http:");assert.equal(origin.hostname,"127.0.0.1");
  const owner=await createAccount("LargeQueueOwner",true);
  const reader=await createAccount("LargeQueueReader");
  const actor=await admin.from("User").select("id,organizationId").eq("email",owner.email).single();
  const readActor=await admin.from("User").select("id,organizationId").eq("email",reader.email).single();
  assert.equal(actor.error,null);assert.equal(readActor.error,null);
  const org=actor.data.organizationId;assert.equal(readActor.data.organizationId,org);
  const p="fad-large-"+randomUUID(),q=v=>"\u0027"+String(v).replaceAll("\u0027","\u0027\u0027")+"\u0027";
  const person=p+"-person",old=p+"-contract-1",notice=p+"-notice-1",role=p+"-reader";
  const day=runFixtureSql("SELECT (date_trunc(\u0027month\u0027,CURRENT_TIMESTAMP AT TIME ZONE \u0027Europe/Stockholm\u0027)+interval \u00271 month\u0027-interval \u00271 day\u0027)::date");
  assert.match(day,/^\d{4}-\d{2}-\d{2}$/);
  runFixtureSql(`
    BEGIN;
    INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(${q(p)},${q(org)},${q(p)},\u0027Synthetic queue street\u0027,\u0027Teststad\u0027);
    INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email,"protectedIdentity") VALUES(${q(person)},${q(org)},\u0027NEVER-RENDER-PROTECTED\u0027,\u0027Synthetic\u0027,${q(p+"@example.invalid")},true);
    INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city)
    SELECT ${q(p)}||\u0027-unit-\u0027||i,${q(org)},${q(p)},${q(p)}||i,\u0027APARTMENT\u0027,\u0027RENTED\u0027,\u0027Synthetic queue street\u0027,\u0027Teststad\u0027 FROM generate_series(1,205) i;
    INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",type,status,"startDate","noticePeriodMonths",rent,"createdAt")
    SELECT ${q(p)}||\u0027-contract-\u0027||i,${q(org)},${q(p)}||\u0027-unit-\u0027||i,${q(p)}||\u0027-contract-\u0027||i,\u0027RESIDENTIAL\u0027,\u0027ACTIVE\u0027,CURRENT_DATE-365,0,5000, TIMESTAMP \u00272020-01-01\u0027+i*interval \u00271 minute\u0027 FROM generate_series(1,205) i;
    INSERT INTO public."ContractParty"("contractId","personId",role) VALUES(${q(old)},${q(person)},\u0027TENANT\u0027);
    INSERT INTO public."Termination"(id,"organizationId","contractId","requestedByPersonId","requestedAt","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    SELECT ${q(p)}||\u0027-notice-\u0027||i,${q(org)},${q(p)}||\u0027-contract-\u0027||i,${q(person)}, TIMESTAMP \u00272020-01-01\u0027+i*interval \u00271 minute\u0027,${q(day)}::date,${q(day)}::date,${q(day)}::date,\u0027REQUESTED\u0027 FROM generate_series(1,205) i;
    INSERT INTO public."MoveOutCase"(id,"organizationId","contractId","terminationId","unitId")
    SELECT ${q(p)}||\u0027-move-\u0027||i,${q(org)},${q(p)}||\u0027-contract-\u0027||i,${q(p)}||\u0027-notice-\u0027||i,${q(p)}||\u0027-unit-\u0027||i FROM generate_series(1,205) i;
    INSERT INTO public."WebhookSubscription"(id,"organizationId",url,secret,events,"createdAt")
    SELECT ${q(p)}||\u0027-sub-\u0027||i,${q(org)},\u0027https://example.invalid/\u0027||${q(p)}||\u0027/\u0027||i,\u0027synthetic-ci-only\u0027,ARRAY[\u0027listing.published\u0027],TIMESTAMP \u00272020-01-01\u0027+i*interval \u00271 minute\u0027 FROM generate_series(1,501) i;
    INSERT INTO public."WebhookDelivery"(id,"organizationId","subscriptionId","eventId","eventType",payload,status,"createdAt") VALUES(${q(p+"-delivery")},${q(org)},${q(p+"-sub-1")},${q(p+"-event")},\u0027listing.published\u0027,\u0027{}\u0027,\u0027DELIVERED\u0027,CURRENT_TIMESTAMP);
    INSERT INTO public."IntegrationConnection"(id,"organizationId",provider,name,settings,"isActive","createdAt")
    SELECT ${q(p)}||\u0027-connection-\u0027||i,${q(org)},\u0027mock\u0027,${q(p)}||\u0027-connection-\u0027||i,\u0027{}\u0027,false,TIMESTAMP \u00272020-01-01\u0027+i*interval \u00271 minute\u0027 FROM generate_series(1,101) i;
    INSERT INTO public."IntegrationSyncJob"(id,"organizationId","connectionId","jobType",status,"createdAt") VALUES(${q(p+"-job")},${q(org)},${q(p+"-connection-1")},\u0027customers\u0027,\u0027COMPLETED\u0027,CURRENT_TIMESTAMP);
    INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(${q(role)},${q(org)},\u0027Synthetic queue reader\u0027,${q(role)});
    INSERT INTO public."RolePermission"("roleId",permission) SELECT ${q(role)},permission FROM unnest(ARRAY[\u0027contracts:read\u0027,\u0027terminations:read\u0027,\u0027persons:read\u0027,\u0027invoices:read\u0027,\u0027audit:read\u0027]) permission;
    INSERT INTO public."UserRole"("userId","roleId") VALUES(${q(readActor.data.id)},${q(role)});
    INSERT INTO public."AuditEvent"(id,"organizationId","actorType","actorId",action,"entityType","entityId","before","after") VALUES(${q(p+"-audit")},${q(org)},\u0027person\u0027,${q(person)},\u0027update\u0027,\u0027contract\u0027,${q(old)},jsonb_build_object(\u0027firstName\u0027,\u0027NEVER-RENDER-PROTECTED\u0027),jsonb_build_object(\u0027access_token\u0027,\u0027NEVER-RENDER-TOKEN\u0027));
    COMMIT;`);
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const contexts=[],errors=[];
  async function session(account){const context=await browser.newContext({viewport:{width:390,height:844},locale:"sv-SE",timezoneId:"Europe/Stockholm"});contexts.push(context);await context.addCookies([...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:origin.origin})));const page=await context.newPage();page.on("pageerror",err=>errors.push(err.message));return page;}
  async function visit(page,path){const response=await page.goto(app+path,{waitUntil:"networkidle"});assert.equal(response.status(),200,path);}
  const page=await session(owner),readPage=await session(reader);
  try {
    const count=Number(runFixtureSql(`SELECT count(*) FROM public."Termination" WHERE "organizationId"=${q(org)}`));
    assert.ok(count>=205);const last=Math.ceil(count/50);
    await visit(page,"/admin/uppsagningar?sida=999&sidstorlek=50");
    await page.getByText("Inga uppsägningar på denna sida.",{exact:true}).waitFor();
    await page.getByRole("link",{name:"Sista sidan",exact:true}).click();
    const row=page.getByRole("row").filter({has:page.getByRole("link",{name:old,exact:true})});
    await row.waitFor();assert.equal(new URL(page.url()).searchParams.get("sida"),String(last));
    assert.equal(runFixtureSql(`SELECT status FROM public."Termination" WHERE id=${q(notice)}`),"REQUESTED");
    await row.getByRole("button",{name:"Bekräfta uppsägning",exact:true}).click();
    await row.getByText("Bekräftad",{exact:true}).waitFor();
    assert.equal(runFixtureSql(`SELECT status FROM public."Termination" WHERE id=${q(notice)}`),"CONFIRMED");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."MoveOutCase" WHERE "terminationId"=${q(notice)}`),"1");
    assert.equal(runFixtureSql(`SELECT count(*) FROM public."Termination" WHERE "organizationId"=${q(org)}`),String(count));
    console.log("FAD148 real browser: 205 older open terminations, stale page recovered, oldest request confirmed, no duplicate move-out case");
    const subUrl="https://example.invalid/"+p+"/1",connectionName=p+"-connection-1";
    await visit(page,"/admin/webhooks?subscriptions=999&sidstorlek=50");
    await page.getByText("Inga prenumerationer på denna sida.",{exact:true}).waitFor();
    const delivery=page.getByRole("region",{name:"Leveranslogg (utgående)",exact:true});
    await delivery.getByText(subUrl,{exact:true}).waitFor();
    await visit(page,"/admin/integrationer?connections=999&sidstorlek=50");
    await page.getByText("Inga anslutningar på denna sida.",{exact:true}).waitFor();
    await page.getByRole("region",{name:"Synkjobb",exact:true}).getByText(connectionName,{exact:true}).waitFor();
    console.log("FAD185 browser: 501 subscriptions and 101 connections; independent old parent labels survive stale catalog pagination");
    await visit(readPage,"/admin/avtal?avtal="+old);
    const protectedRow=readPage.getByRole("row").filter({hasText:old});
    await protectedRow.getByText("Skyddad person",{exact:true}).waitFor();
    assert.ok(!(await readPage.locator("main").innerText()).includes("NEVER-RENDER-PROTECTED"));
    const forbidden=await readPage.goto(app+"/admin/avtal?person="+person,{waitUntil:"networkidle"});
    // Streamed App Router not-found boundaries can return HTTP 200.
    // Require the specific denied UI, no contract table/filter and no sensitive data.
    assert.ok([200,404].includes(forbidden?.status()));
    await readPage.getByRole("heading",{name:"Sidan kunde inte hittas",exact:true}).waitFor();
    assert.equal(await readPage.getByRole("heading",{name:"Avtal",exact:true}).count(),0);
    assert.equal(await readPage.getByText("Visar avtal för vald person.",{exact:true}).count(),0);
    assert.equal(await readPage.getByRole("row").filter({hasText:old}).count(),0);
    assert.ok(!(await readPage.content()).includes("NEVER-RENDER-PROTECTED"));
    await visit(readPage,"/admin/revisionslogg?post="+old);
    await readPage.getByText("Ändrade uppgifter är skyddade eller kan inte verifieras. Händelsens metadata finns kvar.",{exact:true}).first().waitFor();
    const html=await readPage.content();assert.ok(!html.includes("NEVER-RENDER-PROTECTED"));assert.ok(!html.includes("NEVER-RENDER-TOKEN"));
    assert.deepEqual(errors,[]);
    console.log("FAD143 browser: actual protected tenant masked in contract, person filter denied, actor-linked audit secrets absent from HTML");
  } finally {for(const context of contexts)await context.close();await browser.close();}
}
