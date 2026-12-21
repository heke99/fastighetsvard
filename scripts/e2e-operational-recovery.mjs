import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { verifyGuestMaintenanceAdmin } from "./e2e-guest-maintenance-admin.mjs";
import { maintenanceFixtureNumber } from "./lib/maintenance-fixtures.mjs";
import { createSigningPdfFixture } from "./fixtures/signing-pdf.mjs";

/** Synthetic, disposable loopback browser fixtures; never a hosted database. */
export async function verifyOperationalRecovery({ app, admin, createAccount, runFixtureSql }) {
  await verifyGuestMaintenanceReceipt({ app, admin });
  await verifyGuestMaintenanceReceipt({ app, admin, expireBeforeSubmit: true });
  await verifyGuestMaintenanceAdmin({ app, admin, createAccount, runFixtureSql });
  await verifyListingCreationJourney({ app, admin, createAccount, runFixtureSql });
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const owner = await createAccount("OperationalOwner", true);
  const resident = await createAccount("OperationalResident");
  const reader = await createAccount("OperationalReader");
  const lookup = async (table, account) => {
    const { data, error } = await admin.from(table).select("id,organizationId").eq("email", account.email).single();
    assert.equal(error, null);
    return data;
  };
  const actor = await lookup("User", owner);
  const person = await lookup("Person", resident);
  const readActor = await lookup("User", reader);
  const org = actor.organizationId;
  assert.equal(person.organizationId, org);
  assert.equal(readActor.organizationId, org);
  const p = "fad-ops-" + randomUUID();
  const q = value => "'" + String(value).replaceAll("'", "''") + "'";
  const unitId = p + "-unit", listingId = p + "-listing", photoProperty = p + "-photo";
  runFixtureSql(
    'INSERT INTO public."Property" (id,"organizationId",name,address,city,"publiclyListed") VALUES ('+[q(p),q(org),q("Operational fixture"),q("Testgatan 1"),q("Teststad"),"true"].join(",")+'),('+[q(photoProperty),q(org),q("Photo deletion fixture"),q("Testgatan 2"),q("Teststad"),"false"].join(",")+');'+
    'INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent) VALUES ('+[q(unitId),q(org),q(p),q(unitId),"'APARTMENT'","'RENTED'",q("Testgatan 1"),q("Teststad"),"5000"].join(",")+');'+
    'INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",type,status,"startDate","noticePeriodMonths",rent) VALUES ('+[q(p),q(org),q(unitId),q(p),"'RESIDENTIAL'","'ACTIVE'","CURRENT_DATE-2","3","5000"].join(",")+');'+
    'INSERT INTO public."ContractParty" ("contractId","personId",role) VALUES ('+[q(p),q(person.id),"'TENANT'"].join(",")+');'+
    'INSERT INTO public."PersonRole" ("personId",role) VALUES ('+[q(person.id),"'TENANT'"].join(",")+') ON CONFLICT DO NOTHING;'+
    'INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status) VALUES ('+[q(listingId),q(org),q(unitId),q("Operational note fixture"),q(listingId),q("Synthetic listing"),"'RENTAL'","'DRAFT'"].join(",")+');'
  );
  const roleId=p+"-reader-role";
  runFixtureSql('INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES ('+[q(roleId),q(org),q("Synthetic listing reader"),q(p+"-reader")].join(",")+');'+
    'INSERT INTO public."RolePermission"("roleId",permission) VALUES ('+[q(roleId),q("listings:read")].join(",")+');'+
    'INSERT INTO public."UserRole"("userId","roleId") VALUES ('+[q(readActor.id),q(roleId)].join(",")+');');
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const contexts=[],errors=[];
  async function session(account){
    const context=await browser.newContext({viewport:{width:390,height:844},locale:"sv-SE",timezoneId:"Europe/Stockholm"});
    contexts.push(context);
    await context.addCookies([...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:origin.origin})));
    const page=await context.newPage();page.on("pageerror",error=>errors.push(error.message));return page;
  }
  async function visit(page,path){
    const response=await page.goto(app+path,{waitUntil:"networkidle"});assert.equal(response.status(),200,path);
  }
  async function eventually(fn,expected,message){
    const until=Date.now()+15000;
    let actual;
    do {actual=await fn();if(actual===expected)return;await new Promise(r=>setTimeout(r,200));} while(Date.now()<until);
    assert.equal(actual,expected,message);
  }
  const bytes=await sharp({create:{width:24,height:24,channels:3,background:"#abcdee"}}).png().toBuffer();
  const staffPage=await session(owner), tenantPage=await session(resident), readPage=await session(reader);
  try{
    // FAD177: same actual listing, separate authenticated permission contexts.
    const notePath="/admin/annonser?hantera="+listingId;
    await visit(staffPage,notePath);
    await staffPage.locator("summary").filter({hasText:"Anteckningar ("}).click();
    const note="Private synthetic note "+p;
    await staffPage.getByRole("textbox",{name:"Ny anteckning",exact:true}).fill(note);
    await staffPage.getByRole("button",{name:"Spara anteckning",exact:true}).click();
    await eventually(()=>runFixtureSql('SELECT count(*) FROM public."Note" WHERE "entityId"='+q(listingId)+' AND body='+q(note)), "1","Exactly one persisted note");
    await visit(readPage,notePath);
    await readPage.locator("summary").filter({hasText:"Anteckningar ("}).click();
    await readPage.getByText(note,{exact:true}).waitFor();
    assert.equal(await readPage.getByRole("button",{name:"Spara anteckning",exact:true}).count(),0);
    assert.equal(await readPage.getByRole("button",{name:"Ta bort anteckning",exact:true}).count(),0);
    const denied=await tenantPage.goto(app+notePath);
    assert.ok(denied);assert.ok(!tenantPage.url().includes("/admin/annonser"));
    assert.equal(await tenantPage.getByText(note,{exact:true}).count(),0);
    console.log("FAD177 browser: owner note persisted, read-only staff sees note without write/delete, resident denied");

    const emptyUnit = p + "-empty-unit";
    runFixtureSql('INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city) VALUES (' +
      [q(emptyUnit), q(org), q(p), q(emptyUnit), "'APARTMENT'", "'NOT_PUBLISHED'", q("Testgatan 1"), q("Teststad")].join(",") + ");");
    const deleteCases = [
      { table: "Listing", id: listingId, detail: notePath, list: "/admin/annonser", label: "Radera utkast", receipt: "Annonsutkastet raderades." },
      { table: "Unit", id: emptyUnit, detail: "/admin/objekt?objekt=" + emptyUnit, list: "/admin/objekt", label: "Radera", receipt: "Objektet raderades." },
    ];
    for (const { table, id, detail, list, label, receipt } of deleteCases) {
      await visit(staffPage, detail);
      await staffPage.getByRole("button", { name: label, exact: true }).click();
      await staffPage.getByRole("button", { name: "Avbryt", exact: true }).click();
      const remaining = () => runFixtureSql(`SELECT count(*) FROM public."${table}" WHERE id=${q(id)}`);
      assert.equal(remaining(), "1");
      await staffPage.getByRole("button", { name: label, exact: true }).click();
      await staffPage.getByRole("button", { name: "Ja, radera", exact: true }).click();
      await staffPage.waitForURL(app + list + "?raderad=1");
      await staffPage.getByRole("status").filter({ hasText: receipt }).waitFor();
      assert.equal(remaining(), "0");
      assert.equal(runFixtureSql('SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=' + q(id) + " AND action='delete'"), "1");
    }
    await visit(staffPage, "/admin/objekt?objekt=" + unitId);
    await staffPage.getByRole("button", { name: "Radera", exact: true }).click();
    await staffPage.getByRole("button", { name: "Ja, radera", exact: true }).click();
    await staffPage.getByRole("alert").filter({ hasText: "Objektet kan inte raderas" }).waitFor();
    assert.equal(new URL(staffPage.url()).searchParams.get("objekt"), unitId);
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Unit" WHERE id=' + q(unitId)), "1");
    console.log("Admin deletion E2E: cancellation, listing and unit receipts, and a blocked occupied unit retained in detail");

    // FAD171: submit with real uploaded file, drop only the committed action
    // response, then use the same operation identifier on retry.
    const maintenancePath="/mina-sidor/felanmalan/ny?unit="+unitId;
    await visit(tenantPage,maintenancePath);
    const title="Synthetic lost maintenance receipt "+p;
    const desc="A disposable acceptance test for lost response and idempotent retry.";
    await tenantPage.getByRole("radio",{name:"VVS",exact:true}).check();
    await tenantPage.getByLabel("Rubrik").fill(title);
    await tenantPage.getByLabel("Beskrivning").fill(desc);
    await tenantPage.getByLabel("Bilder eller dokument",{exact:true}).setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:bytes});
    let lost=false;
    const match=url=>url.pathname==="/mina-sidor/felanmalan/ny";
    const drop=async route=>{
      const req=route.request();
      if(!lost&&req.method()==="POST"&&req.headers()["next-action"]&&req.postData()?.includes(title)){
        const res=await route.fetch();assert.equal(res.status(),200);lost=true;await route.abort("connectionreset");
      }else await route.continue();
    };
    await tenantPage.route(match,drop);
    try{
      await tenantPage.getByRole("button",{name:"Skicka felanmälan",exact:true}).click();
      await tenantPage.getByText("Svaret uteblev. Försök skicka samma felanmälan igen.",{exact:true}).waitFor();
      assert.equal(lost,true);
      assert.equal(await tenantPage.getByLabel("Rubrik").inputValue(),title);
      assert.equal(await tenantPage.getByLabel("Beskrivning").inputValue(),desc);
    }finally{await tenantPage.unroute(match,drop);}
    const requests=()=>runFixtureSql('SELECT count(*) FROM public."MaintenanceRequest" WHERE "organizationId"='+q(org)+' AND title='+q(title));
    assert.equal(requests(),"1");
    const requestId=runFixtureSql('SELECT id FROM public."MaintenanceRequest" WHERE "organizationId"='+q(org)+' AND title='+q(title));
    await tenantPage.getByRole("button",{name:"Skicka felanmälan",exact:true}).click();
    await tenantPage.getByRole("heading",{name:"Din felanmälan är mottagen",exact:true}).waitFor();
    assert.equal(requests(),"1");
    const attachmentQuery='SELECT count(*) FROM public."Document" WHERE "maintenanceRequestId"='+q(requestId)+' AND sha256='+q(createHash("sha256").update(bytes).digest("hex"));
    assert.equal(runFixtureSql(attachmentQuery),"1");
    console.log("FAD171 browser: real committed lost response, retained form, same request and one verified attachment after retry");

    // FAD151: actual property photo adoption, cancel, then whole property delete.
    const propertyPath="/admin/fastigheter?fastighet="+photoProperty;
    await visit(staffPage,propertyPath);
    await staffPage.getByText("Redigera",{exact:true}).click();
    await staffPage.getByLabel("Ladda upp fastighetsfoto",{exact:true}).setInputFiles({name:"photo.png",mimeType:"image/png",buffer:bytes});
    await staffPage.getByRole("button",{name:"Spara ändringar",exact:true}).click();
    const photo=()=>runFixtureSql('SELECT coalesce("photoUrl",\'\') FROM public."Property" WHERE id='+q(photoProperty));
    // The returned path, not a guessed object key, determines what is tested.
    let photoUrl="";
    const deadline=Date.now()+15000;
    do{photoUrl=photo();if(photoUrl)break;await new Promise(r=>setTimeout(r,200));}while(Date.now()<deadline);
    assert.match(photoUrl,/^\/api\/media\/fastighet\//);
    const key="property-photos/"+photoProperty+"/"+photoUrl.split("/").at(-1);
    const before=await admin.storage.from("listing-media").download(key);
    assert.equal(before.error,null);
    assert.equal(runFixtureSql('SELECT count(*) FROM public."ListingMediaDeletion" WHERE "storageKey"='+q(key)),"0");
    await visit(staffPage,propertyPath);
    await staffPage.getByRole("button",{name:"Radera",exact:true}).click();
    await staffPage.getByRole("button",{name:"Avbryt",exact:true}).click();
    assert.equal(photo(),photoUrl);
    await staffPage.getByRole("button",{name:"Radera",exact:true}).click();
    await staffPage.getByRole("button",{name:"Ja, radera",exact:true}).click();
    await staffPage.waitForURL(app + "/admin/fastigheter?raderad=1");
    await staffPage.getByRole("status").filter({ hasText: "Fastigheten raderades." }).waitFor();
    await eventually(()=>runFixtureSql('SELECT count(*) FROM public."Property" WHERE id='+q(photoProperty)),"0","Confirmed property deletion");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."ListingMediaDeletion" WHERE "storageKey"='+q(key)),"1");
    const cron=process.env.CRON_SECRET;assert.ok(cron);
    const cleanup=await fetch(app+"/api/internal/webhooks/process",{headers:{authorization:"Bearer "+cron}});
    assert.equal(cleanup.status,200);await cleanup.text();
    await eventually(()=>runFixtureSql('SELECT count(*) FROM public."ListingMediaDeletion" WHERE "storageKey"='+q(key)),"0","Cleanup acknowledges actual absence");
    const removed=await admin.storage.from("listing-media").download(key);assert.ok(removed.error&&!removed.data);
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Property" WHERE id='+q(p)),"1");
    console.log("FAD151 browser: actual photo adoption, canceled delete, confirmed property deletion, durable cleanup and actual object absence");

    // FAD217: separately aged synthetic closed case; real storage, actual
    // confirmation, and no removal of a distinct unassessed document.
    const closed=p+"-closed", due=p+"-due", unassessed=p+"-unassessed";
    const dueKey=[org,person.id,closed,"due.png"].join("/"), keepKey=[org,person.id,closed,"keep.png"].join("/");
    for(const k of [dueKey,keepKey]) assert.equal((await admin.storage.from("maintenance-files").upload(k,bytes,{contentType:"image/png"})).error,null);
    runFixtureSql(
      maintenanceFixtureNumber(q(org)) +
      ' INSERT INTO public."MaintenanceRequest" (id,"organizationId","requestNumber",category,title,description,status,"personId","unitId","propertyId") SELECT ' +
      [q(closed),q(org),'"value"',q("VVS"),q("Synthetic retention fixture"),q("Synthetic closed case"),"'CLOSED'",q(person.id),q(unitId),q(p)].join(",") +
      ' FROM maintenance_fixture_number;' +
      'INSERT INTO public."Document" (id,"organizationId",type,title,"fileName","mimeType","sizeBytes","storageKey",sha256,"retentionUntil","storageBucket","personId","maintenanceRequestId") VALUES '+
      '(' + [q(due),q(org),"'OTHER'",q("Synthetic due"),q("due.png"),q("image/png"),bytes.length,q(dueKey),q(createHash("sha256").update(bytes).digest("hex")),"now()-interval '1 day'","'maintenance-files'",q(person.id),q(closed)].join(",")+'),'+
      '(' + [q(unassessed),q(org),"'OTHER'",q("Synthetic unassessed"),q("keep.png"),q("image/png"),bytes.length,q(keepKey),q(createHash("sha256").update(bytes).digest("hex")),"NULL","'maintenance-files'",q(person.id),q(closed)].join(",")+');'
    );
    await visit(staffPage,"/admin/hyresgaster/gallring?sidstorlek=100");
    const dueRow=staffPage.getByRole("row").filter({hasText:due});
    const keepRow=staffPage.getByRole("row").filter({hasText:unassessed});
    await dueRow.waitFor();await keepRow.waitFor();
    assert.equal(await keepRow.getByRole("button",{name:"Gallra bilagan",exact:true}).count(),0);
    await dueRow.getByRole("checkbox").check();
    await dueRow.getByRole("button",{name:"Gallra bilagan",exact:true}).click();
    await eventually(()=>runFixtureSql('SELECT count(*) FROM public."Document" WHERE id='+q(due)),"0","Confirmed eligible document purged");
    const absent=await admin.storage.from("maintenance-files").download(dueKey);assert.ok(absent.error&&!absent.data);
    assert.equal((await admin.storage.from("maintenance-files").download(keepKey)).error,null);
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Document" WHERE id='+q(unassessed)),"1");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."AuditEvent" WHERE "entityId"='+q(due)+" AND action='maintenance_document_purged'"),"1");
    assert.deepEqual(errors,[]);
    console.log("FAD217 browser: explicit eligible purge, document and real bytes removed, audit retained, unassessed document and bytes preserved");
  }finally{for(const context of contexts)await context.close();await browser.close();}
}

/** Full creation and publication via the real browser; no direct fixture writes
 * other than the existing isolated test account setup. CI disposes the stack. */
export async function verifyListingCreationJourney({ app, admin, createAccount, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const owner = await createAccount("ListingJourneyOwner", true);
  const applicant = await createAccount("ListingJourneyApplicant");
  const {data: actor,error} = await admin.from("User").select("id,organizationId").eq("email",owner.email).single();
  assert.equal(error,null);
  const org=actor.organizationId;
  const token="Listing journey "+randomUUID();
  const q=value=>"'"+String(value).replaceAll("'","''")+"'";
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const contexts=[],errors=[];
  async function session(account,width){
    const c=await browser.newContext({viewport:{width,height:900},locale:"sv-SE",timezoneId:"Europe/Stockholm"});
    contexts.push(c);
    if(account)await c.addCookies([...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:origin.origin})));
    const p=await c.newPage();p.on("pageerror",e=>errors.push(e.message));return p;
  }
  async function visit(p,path){const r=await p.goto(app+path,{waitUntil:"networkidle"});assert.equal(r?.status(),200,path);}
  async function awaitValue(fn,predicate,message){
    const deadline=Date.now()+45000;let v;
    do{v=await fn();if(predicate(v))return v;await new Promise(r=>setTimeout(r,200));}while(Date.now()<deadline);
    assert.fail(message+"; observed "+String(v));
  }
  const exact=v=>actual=>actual===v;
  const staff=await session(owner,1280), guest=await session(null,390), other=await session(applicant,390);
  const mediaDirectory=mkdtempSync(join(tmpdir(),"faddebo-listing-photos-"));
  try{
    const createPropertyPath="/admin/fastigheter?vy=ny";
    async function fillProperty(year){
      await staff.getByLabel("Namn",{exact:true}).fill(token);
      await staff.getByLabel("Adress",{exact:true}).fill("Testgatan 1");
      await staff.getByLabel("Ort",{exact:true}).fill("Teststad");
      await staff.getByLabel("Postnummer",{exact:true}).fill("592 30");
      await staff.getByLabel("Energiklass",{exact:true}).fill("F");
      await staff.getByLabel("Byggnadsår",{exact:true}).fill(year);
      await staff.getByLabel("Visa i den publika fastighetskatalogen",{exact:true}).check();
    }
    await visit(staff,createPropertyPath);
    const propFilter='"organizationId"='+q(org)+' AND name='+q(token);
    const invalidYear=new Date().getFullYear()+70;
    const yearError=staff.getByText("Ange ett giltigt fyrsiffrigt byggnadsår.",{exact:true});
    await fillProperty(String(invalidYear));
    await staff.getByRole("button",{name:"Skapa fastighet",exact:true}).click();
    await yearError.waitFor();
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Property" WHERE '+propFilter),"0");
    await staff.getByLabel("Byggnadsår",{exact:true}).fill("1960");
    let propertyAfterCommit;
    const dropPropertyResponse=async route=>{
      const request=route.request();
      if(request.method()!=="POST"||!request.headers()["next-action"]) return route.continue();
      try {
        const response=await route.fetch();
        assert.equal(response.status(),200);
        propertyAfterCommit=runFixtureSql('SELECT id FROM public."Property" WHERE '+propFilter);
        assert.ok(propertyAfterCommit);
      } finally { await route.abort("connectionreset"); }
    };
    await staff.route(origin.origin+createPropertyPath,dropPropertyResponse);
    try {
      await staff.getByRole("button",{name:"Skapa fastighet",exact:true}).click();
      await staff.getByRole("alert").filter({hasText:"Svaret uteblev"}).waitFor();
    } finally { await staff.unroute(origin.origin+createPropertyPath,dropPropertyResponse); }
    await visit(staff,createPropertyPath);
    await fillProperty("1960");
    await staff.getByRole("button",{name:"Kontrollera samma försök",exact:true}).click();
    const property=await awaitValue(()=>runFixtureSql('SELECT id FROM public."Property" WHERE '+propFilter),v=>Boolean(v),"Property was persisted by UI");
    const propertyPath="/admin/fastigheter/"+encodeURIComponent(property);
    const propertyLink=staff.getByRole("link",{name:"Öppna fastigheten",exact:true});
    await propertyLink.waitFor();
    assert.equal(property,propertyAfterCommit);
    assert.equal(await propertyLink.getAttribute("href"),propertyPath);
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Property" WHERE '+propFilter),"1");
    runFixtureSql('UPDATE public."Property" SET "yearBuilt"='+invalidYear+' WHERE '+propFilter);
    const propertyEditor=staff.locator("details").filter({has:staff.getByText("Redigera",{exact:true})});
    const catalogVisibility=propertyEditor.getByLabel("Visa i den publika fastighetskatalogen",{exact:true});
    await visit(staff,propertyPath);
    await propertyEditor.locator("summary").click();
    await catalogVisibility.uncheck();
    await propertyEditor.getByRole("button",{name:"Spara ändringar",exact:true}).click();
    await awaitValue(()=>runFixtureSql('SELECT "publiclyListed" FROM public."Property" WHERE '+propFilter),exact("f"),"Property with a legacy year was hidden");
    assert.equal(runFixtureSql('SELECT "yearBuilt" FROM public."Property" WHERE '+propFilter),String(invalidYear));
    await visit(guest,"/vara-fastigheter");
    assert.equal(await guest.getByRole("heading",{name:token,exact:true}).count(),0);
    await visit(staff,propertyPath);
    await propertyEditor.locator("summary").click();
    await catalogVisibility.check();
    await propertyEditor.getByRole("button",{name:"Spara ändringar",exact:true}).click();
    await yearError.waitFor();
    await propertyEditor.getByLabel("Byggnadsår",{exact:true}).fill("1960");
    await propertyEditor.getByLabel("Postnummer",{exact:true}).fill("592 31");
    await propertyEditor.getByLabel("Kommun",{exact:true}).fill("Testkommun");
    await propertyEditor.getByLabel("Energiklass",{exact:true}).fill("B");
    await propertyEditor.getByLabel("Akutnummer",{exact:true}).fill("0701234567");
    await propertyEditor.getByRole("button",{name:"Spara ändringar",exact:true}).click();
    await awaitValue(()=>runFixtureSql('SELECT "publiclyListed" FROM public."Property" WHERE '+propFilter),exact("t"),"Corrected property was made visible");
    assert.equal(runFixtureSql('SELECT concat_ws(\'|\',"postalCode",municipality,"energyClass","emergencyPhone") FROM public."Property" WHERE '+propFilter),"592 31|Testkommun|B|0701234567");
    await visit(guest,"/vara-fastigheter/"+encodeURIComponent(property));
    await guest.getByText("Testgatan 1, 592 31 Teststad",{exact:true}).waitFor();
    console.log("FAD acceptance property PASS: creation replay, legacy-year hide and corrected metadata after republication");

    // A real JPEG above the Server Action body limit must be reduced before upload.
    const pixels = Buffer.alloc(3000 * 2250 * 3);
    let seed = 42;
    for (let index = 0; index < pixels.length; index += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      pixels[index] = seed >>> 24;
    }
    const largePhoto = await sharp(pixels, { raw: { width: 3000, height: 2250, channels: 3 } }).jpeg({ quality: 100 }).toBuffer();
    assert.ok(largePhoto.length > 5 * 1024 * 1024 && largePhoto.length < 15 * 1024 * 1024);
    await visit(staff, propertyPath);
    await propertyEditor.locator("summary").click();
    await propertyEditor.getByLabel("Ladda upp fastighetsfoto", { exact: true })
      .setInputFiles({ name: "fastighet.jpg", mimeType: "image/jpeg", buffer: largePhoto });
    await propertyEditor.getByRole("button", { name: "Spara ändringar", exact: true }).click();
    const uploadedPhotoPath = await awaitValue(() => runFixtureSql('SELECT "photoUrl" FROM public."Property" WHERE ' + propFilter),
      value => value.startsWith("/api/media/fastighet/"), "Large property photo was persisted");
    const photoResponse = await guest.request.get(app + uploadedPhotoPath);
    assert.equal(photoResponse.status(), 200);
    const photoBytes = await photoResponse.body();
    assert.ok(photoBytes.length <= 4 * 1024 * 1024);
    const photoMetadata = await sharp(photoBytes).metadata();
    assert.equal(photoMetadata.format, "jpeg");
    assert.equal(photoMetadata.width, 2400);
    await visit(guest, "/vara-fastigheter/" + encodeURIComponent(property));
    const publicPhoto = guest.getByRole("img", { name: "Foto av " + token, exact: true });
    assert.equal(await publicPhoto.evaluate(async image => { await image.decode(); return image.naturalWidth; }), 2400);
    console.log("Property photo PASS: browser reduced a large original and the guest decoded the saved image");

    async function createJourneyUnit(number,address){
      await visit(staff,"/admin/objekt?vy=ny&fastighet="+encodeURIComponent(property));
      await staff.locator('select[name="propertyId"]').selectOption(property);
      await staff.locator('input[name="unitNumber"]').fill(number);
      await staff.locator('input[name="address"]').fill(address);
      await staff.locator('input[name="city"]').fill("Teststad");
      await staff.locator('input[name="rent"]').fill("5500");
      await staff.getByRole("button",{name:"Skapa objekt",exact:true}).click();
      const unitFilter='"organizationId"='+q(org)+' AND "propertyId"='+q(property)+' AND "unitNumber"='+q(number);
      const unit=await awaitValue(()=>runFixtureSql('SELECT id FROM public."Unit" WHERE '+unitFilter),v=>Boolean(v),"Unit was persisted by UI");
      assert.equal(runFixtureSql('SELECT count(*) FROM public."Unit" WHERE '+unitFilter),"1");
      return unit;
    }
    const unit=await createJourneyUnit(token,"Testgatan 1");
    const nextNumber="Repeat "+randomUUID();
    const nextUnit=await createJourneyUnit(nextNumber,"Testgatan 2");
    console.log("FAD acceptance unit PASS: UI created one unit linked to the property");
    await visit(staff,"/admin/annonser?vy=ny&objekt="+encodeURIComponent(unit));
    await staff.locator('select[name="unitId"]').selectOption(unit);
    assert.equal(await staff.locator('input[name="category"]').inputValue(), "RENTAL");
    assert.equal(await staff.locator('output#category').innerText(), "Uthyrning");
    await staff.locator('input[name="title"]').fill(token);
    await staff.locator('textarea[name="description"]').fill("Synthetic listing acceptance description, never published on a hosted site.");
    await staff.locator('input[name="rent"]').fill("5500");
    await staff.locator('input[name="contactEmail"]').fill("listing-test@example.invalid");
    const sameNameBytes=await Promise.all([10,190].map(r=>sharp({create:{width:96,height:72,channels:3,background:{r,g:80,b:90}}}).png({compressionLevel:0}).toBuffer()));
    assert.equal(sameNameBytes[0].length,sameNameBytes[1].length);
    assert.notDeepEqual(sameNameBytes[0],sameNameBytes[1]);
    const fileInput=staff.getByLabel("Bilder på objektet",{exact:true});
    for (const [index,bytes] of sameNameBytes.entries()) {
      const directory=join(mediaDirectory,String(index));
      mkdirSync(directory);
      const path=join(directory,"rum.png");
      writeFileSync(path,bytes);
      utimesSync(path,1700000000,1700000000);
      await fileInput.setInputFiles(path);
    }
    const sameNamePreviews=staff.getByRole("img",{name:"Förhandsvisning: rum.png",exact:true});
    await sameNamePreviews.nth(1).waitFor();
    const files=await Promise.all(Array.from({length:8},async(_,i)=>({name:"acceptance-"+i+".png",mimeType:"image/png",buffer:await sharp({create:{width:64,height:48,channels:3,background:{r:20+i*20,g:100,b:150}}}).png().toBuffer()})));
    const unreadable={name:"syntetiskt-olaslig.heic",mimeType:"image/heic",buffer:Buffer.from("synthetic undecodable image")};
    await fileInput.setInputFiles([files[0],unreadable,...files.slice(1)]);
    const selectionError=staff.getByRole("alert").filter({hasText:"Filer som inte lades till"});
    await selectionError.getByText(unreadable.name,{exact:true}).waitFor();
    await selectionError.getByText(/kan inte konvertera HEIC\/HEIF/).waitFor();
    for (const file of files) await staff.getByRole("img",{name:"Förhandsvisning: "+file.name,exact:true}).waitFor();
    assert.equal(await sameNamePreviews.count(),2);
    assert.equal(await staff.getByRole("img",{name:"Förhandsvisning: "+unreadable.name,exact:true}).count(),0);
    await staff.getByRole("button",{name:"Skapa annons (utkast)",exact:true}).click();
    const listingFilter='"organizationId"='+q(org)+' AND "unitId"='+q(unit)+' AND title='+q(token);
    const listing=await awaitValue(()=>runFixtureSql('SELECT id FROM public."Listing" WHERE '+listingFilter),v=>Boolean(v),"Listing was persisted by UI");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Listing" WHERE '+listingFilter),"1");
    assert.equal(runFixtureSql('SELECT status FROM public."Listing" WHERE id='+q(listing)),"DRAFT");
    const mediaFilter='"unitId"='+q(unit);
    await awaitValue(()=>runFixtureSql('SELECT count(*) FROM public."UnitMedia" WHERE '+mediaFilter),exact("10"),"All ten images were persisted");
    await staff.getByRole("link",{name:"Fortsätt redigera och publicera",exact:true}).waitFor();
    const nextDraft=staff.getByRole("button",{name:"Skapa nästa annons",exact:true});
    const unitChoice=staff.locator('select[name="unitId"]');
    async function startFresh(){
      await nextDraft.click();
      await unitChoice.waitFor();
      await staff.waitForLoadState("networkidle");
      assert.equal(await unitChoice.inputValue(),"");
      assert.equal(await staff.locator('input[name="title"]').inputValue(),"");
      assert.equal(await staff.locator('img[alt^="Förhandsvisning:"]').count(),0);
    }
    await startFresh();
    const search=staff.locator("#unit-search");
    for(const text of [nextNumber,token,nextNumber]){
      const done=staff.waitForResponse(r=>{
        const url=new URL(r.url());
        return url.pathname==="/admin/annonser/objektsok" && url.searchParams.get("q")===text;
      });
      await search.fill(text);
      assert.equal((await done).status(),200);
      const expected=text===token?unit:nextUnit;
      await unitChoice.locator('option[value="'+expected+'"]').waitFor({state:"attached"});
      await awaitValue(()=>unitChoice.locator("option").count(),exact(2),"Filter leaves only the placeholder and selected match");
    }
    await unitChoice.selectOption(nextUnit);
    await staff.locator('input[name="title"]').fill(nextNumber);
    await staff.locator('textarea[name="description"]').fill("Second synthetic listing, private draft only.");
    await staff.locator('input[name="contactEmail"]').fill("listing-test@example.invalid");
    await fileInput.setInputFiles(files[0]);
    await staff.getByRole("img",{name:"Förhandsvisning: "+files[0].name,exact:true}).waitFor();
    await staff.getByRole("button",{name:"Skapa annons (utkast)",exact:true}).click();
    await nextDraft.waitFor();
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Listing" WHERE "unitId"='+q(nextUnit)+' AND status='+q("DRAFT")+' AND title='+q(nextNumber)),"1");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."UnitMedia" WHERE "unitId"='+q(nextUnit)),"1");
    await startFresh();
    console.log("Repeat listing PASS: repeated filters, reused photo on another unit, clean same-URL restart");
    const media=await admin.from("UnitMedia").select("id,url,sortOrder,storageKey").eq("unitId",unit).order("sortOrder").order("id");
    assert.equal(media.error,null);assert.equal(media.data.length,10);
    for (const [index,bytes] of sameNameBytes.entries()) {
      const stored=await admin.storage.from("listing-media").download(media.data[index].storageKey);
      assert.equal(stored.error,null);
      assert.deepEqual(Buffer.from(await stored.data.arrayBuffer()),bytes);
    }
    console.log("FAD acceptance upload persisted PASS: one draft and 10 stored media records");
    const slug=runFixtureSql('SELECT slug FROM public."Listing" WHERE id='+q(listing));
    const publicPath="/annons/"+encodeURIComponent(slug);
    // Next App Router may stream the not-found boundary with HTTP 200.
    // Require the real unavailable UI, absence of private data and denied bytes.
    async function assertUnavailable(privateDescription){
      const response=await guest.goto(app+publicPath,{waitUntil:"networkidle"});
      assert.ok([200,404].includes(response?.status()),"Unavailable listing returns an expected document response");
      await guest.getByRole("heading",{name:"Annonsen är inte tillgänglig",exact:true}).waitFor();
      assert.equal(await guest.getByRole("heading",{name:token,exact:true}).count(),0);
      assert.equal(await guest.getByText(privateDescription,{exact:true}).count(),0);
      assert.equal(await guest.getByRole("link",{name:"Ansök om objektet",exact:true}).count(),0);
      for(const image of media.data)assert.equal((await guest.request.get(app+"/api/media/annons/"+image.id)).status(),404,"Private image must remain inaccessible");
    }
    await assertUnavailable("Synthetic listing acceptance description, never published on a hosted site.");
    console.log("FAD acceptance listing/upload PASS: 1 draft, 10 media rows, anonymous draft denied");
    const editPath="/admin/annonser?hantera="+encodeURIComponent(listing);
    await visit(staff,editPath);
    await staff.locator("summary").filter({hasText:"Hantera bilder"}).click();
    const olderTab=await staff.context().newPage();
    try {
      await visit(olderTab,editPath);
      await olderTab.locator("summary").filter({hasText:"Hantera bilder"}).click();
      const currentCaption=staff.locator("form").filter({has:staff.getByLabel("Alternativtext",{exact:true})}).first();
      const olderCaption=olderTab.locator("form").filter({has:olderTab.getByLabel("Alternativtext",{exact:true})}).first();
      await currentCaption.getByLabel("Alternativtext",{exact:true}).fill("Fönster mot den syntetiska gården");
      await currentCaption.getByRole("button",{name:"Spara alternativtext",exact:true}).click();
      await currentCaption.getByRole("status").filter({hasText:"Alternativtexten sparades."}).waitFor();
      await olderCaption.getByLabel("Alternativtext",{exact:true}).fill("Utkast från den äldre fliken");
      await olderCaption.getByRole("button",{name:"Spara alternativtext",exact:true}).click();
      await olderCaption.getByRole("alert").filter({hasText:"Alternativtexten har ändrats av någon annan."}).waitFor();
      assert.equal(await olderCaption.getByLabel("Alternativtext",{exact:true}).inputValue(),"Utkast från den äldre fliken");
      assert.equal(runFixtureSql('SELECT caption FROM public."UnitMedia" WHERE id='+q(media.data[0].id)),"Fönster mot den syntetiska gården");
      await olderCaption.getByRole("button",{name:"Använd sparad text",exact:true}).click();
      assert.equal(await olderCaption.getByLabel("Alternativtext",{exact:true}).inputValue(),"Fönster mot den syntetiska gården");
      console.log("FAD acceptance caption PASS: stale owner tab kept its draft and could read the saved version without overwriting it");
    } finally { await olderTab.close(); }
    const order=()=>runFixtureSql('SELECT id FROM public."UnitMedia" WHERE '+mediaFilter+' ORDER BY "sortOrder","createdAt",id LIMIT 1');
    const before=order();
    await staff.getByRole("button",{name:"Flytta bild 2 bakåt i ordningen",exact:true}).click();
    const after=await awaitValue(order,v=>v!==before&&Boolean(v),"Image order changed in database");
    const updatedCover=staff.locator(`img[src="/api/media/annons/${after}"]`).locator("..").getByText("Omslag",{exact:true});
    await updatedCover.waitFor();
    const selectCover=staff.getByRole("button",{name:"Gör till omslag",exact:true}).last();
    const cover=(await selectCover.locator("xpath=ancestor::li[1]").getByRole("img").getAttribute("src")).split("/").at(-1);
    assert.notEqual(cover,after);
    await selectCover.click();
    await awaitValue(order,exact(cover),"Cover selection persisted");
    const editor=staff.getByRole("region",{name:"Redigera annons"});
    await editor.locator('textarea[name="description"]').fill("Updated synthetic description with ten images.");
    await editor.locator('input[name="rent"]').fill("6250");
    await awaitValue(()=>runFixtureSql('SELECT rent::numeric::text FROM public."Listing" WHERE id='+q(listing)),v=>Number(v)===6250,"Updated rent persisted");
    assert.equal(runFixtureSql('SELECT description FROM public."Listing" WHERE id='+q(listing)),"Updated synthetic description with ten images.");
    await visit(staff,editPath);
    async function approveCover() {
      const shown = editor.getByRole("img", { name: "Aktuellt omslag för publicering", exact: true });
      await shown.waitFor();
      assert.equal(await shown.getAttribute("src"), "/api/media/annons/" + order());
      const confirm = editor.getByRole("checkbox", {
        name: "Jag har granskat annonsen och vill publicera den. Jag godkänner bilden ovan som omslag.",
        exact: true,
      });
      assert.equal(await confirm.isChecked(), false);
      await confirm.check();
    }
    await approveCover();
    runFixtureSql('UPDATE public."Listing" SET "contactName"='+q('Samtidig ändring')+' WHERE id='+q(listing));
    await staff.getByRole("button",{name:"Publicera annons",exact:true}).click();
    await editor.getByRole("alert").filter({hasText:"Uppgifterna har ändrats av någon annan"}).waitFor();
    assert.equal(runFixtureSql('SELECT status FROM public."Listing" WHERE id='+q(listing)),"DRAFT");
    await visit(staff,editPath);
    await approveCover();
    await staff.getByRole("button",{name:"Publicera annons",exact:true}).click();
    await awaitValue(()=>runFixtureSql('SELECT status FROM public."Listing" WHERE id='+q(listing)),exact("PUBLISHED"),"Publication persisted");
    for(const viewport of [390,1280]){
      await guest.setViewportSize({width:viewport,height:900});
      await visit(guest,publicPath);
      await guest.getByRole("heading",{name:token,exact:true}).waitFor();
      await guest.getByText("Updated synthetic description with ten images.",{exact:true}).waitFor();
    }
    for(const image of media.data){
      const response=await guest.request.get(app+"/api/media/annons/"+image.id);
      assert.equal(response.status(),200,"Published image must be readable");
      assert.ok((await response.body()).length>0);
      assert.match(response.headers()["content-type"],/^image\//);
    }
    console.log("FAD acceptance publication PASS: persisted edit, cover/order, public mobile/desktop and 10 readable images");

    const coverTab = await staff.context().newPage();
    try {
      await visit(staff,editPath);
      await visit(coverTab,editPath);
      for (const page of [staff,coverTab]) await page.locator("summary").filter({hasText:"Hantera bilder"}).click();
      const currentChoice = staff.getByRole("button",{name:"Gör till omslag",exact:true}).first();
      const staleChoice = coverTab.getByRole("button",{name:"Gör till omslag",exact:true}).last();
      const choiceId = async button => (await button.locator("xpath=ancestor::li").getByRole("img").getAttribute("src")).split("/").at(-1);
      const currentId = await choiceId(currentChoice);
      const staleId = await choiceId(staleChoice);
      assert.notEqual(currentId,staleId);
      assert.equal(order(),cover);
      await currentChoice.click();
      await awaitValue(order,exact(currentId),"Current cover selection persisted");
      await staleChoice.click();
      await coverTab.getByRole("alert").filter({hasText:"Bilderna har ändrats. Ladda om sidan innan du ordnar dem igen."}).waitFor();
      assert.equal(order(),currentId,"Older cover selection cannot overwrite the current cover");
      await visit(guest,publicPath);
      const publicCover=guest.getByRole("button",{name:/^Förstora /}).first().getByRole("img");
      await publicCover.waitFor();
      const publicSource=await publicCover.evaluate(async image=>{await image.decode();return new URL(image.currentSrc).pathname;});
      assert.equal(publicSource,`/api/media/annons/${currentId}`);
      console.log("FAD cover conflict PASS: current choice stayed visible and stale owner tab received a reload prompt");
    } finally { await coverTab.close(); }

    await other.goto(app+editPath);
    assert.ok(!new URL(other.url()).pathname.startsWith("/admin"),"Applicant cannot access staff editor");
    await visit(staff,editPath);
    await staff.getByRole("button",{name:"Avpublicerad",exact:true}).click();
    await awaitValue(()=>runFixtureSql('SELECT status FROM public."Listing" WHERE id='+q(listing)),exact("UNPUBLISHED"),"Unpublication persisted");
    await assertUnavailable("Updated synthetic description with ten images.");
    assert.deepEqual(errors,[]);
    console.log("FAD acceptance unpublication/access PASS: applicant denied staff editor, listing and all 10 images no longer public");
    // Republish the same actual listing and exercise the continuous leasing journey.
    await visit(staff,editPath);
    await approveCover();
    await staff.getByRole("button",{name:"Publicera annons",exact:true}).click();
    await awaitValue(()=>runFixtureSql('SELECT status FROM public."Listing" WHERE id='+q(listing)),exact("PUBLISHED"),"Republication persisted");
    const {data:person,error:personError}=await admin.from("Person").select("id,organizationId").eq("email",applicant.email).single();
    assert.equal(personError,null);assert.equal(person.organizationId,org);
    await visit(other,publicPath+"/ansok");
    await other.locator('select[name="employment"]').selectOption("student");
    const monthlyIncome=other.locator('input[name="monthlyIncome"]');
    await monthlyIncome.fill("100000001");
    assert.equal(await monthlyIncome.evaluate(input=>input.validity.rangeOverflow),true,"Income above the SQL limit must be rejected in the form");
    await monthlyIncome.fill("30000");
    await other.locator('input[name="consent"]').check();
    await other.getByRole("button",{name:"Skicka ansökan",exact:true}).click();
    const appFilter='"listingId"='+q(listing)+' AND "mainApplicantPersonId"='+q(person.id);
    const application=await awaitValue(()=>runFixtureSql('SELECT id FROM public."Application" WHERE '+appFilter),v=>Boolean(v),"Application persisted");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Application" WHERE '+appFilter),"1");
    await other.waitForURL(/\/mina-sidor\/ansokningar\?skickad=/);
    await visit(other,publicPath);
    const applicationLink=other.getByRole("link",{name:"Visa din ansökan",exact:true}).first();
    const portalDetail="/mina-sidor/ansokningar/"+encodeURIComponent(application);
    assert.equal(await applicationLink.getAttribute("href"),portalDetail);
    await applicationLink.click();
    await other.waitForURL(app+portalDetail);
    const detail="/admin/ansokningar/"+encodeURIComponent(application);
    const appStatus=()=>runFixtureSql('SELECT status FROM public."Application" WHERE id='+q(application));
    assert.equal(appStatus(),"SUBMITTED");
    for(const next of ["RECEIVED","UNDER_REVIEW"]){
      await visit(staff,detail);
      const action=staff.locator('form:has(input[name="toStatus"][value="'+next+'"])');
      await action.locator('button[type="submit"]').click();
      await awaitValue(appStatus,exact(next),"Application transition "+next);
    }
    await visit(staff,detail);
    const send=staff.locator("form").filter({has:staff.getByRole("button",{name:"Skicka erbjudande",exact:true})});
    assert.equal(await send.locator('input[name="reviewedRent"]').inputValue(),"6250");
    runFixtureSql('UPDATE public."Listing" SET rent=6300 WHERE id='+q(listing));
    await send.locator('input[name="confirm"]').check();
    await send.getByRole("button",{name:"Skicka erbjudande",exact:true}).click();
    await staff.getByRole("alert").filter({hasText:"Uppgifterna har ändrats av någon annan"}).waitFor();
    assert.equal(appStatus(),"UNDER_REVIEW");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Offer" WHERE "applicationId"='+q(application)),"0");
    runFixtureSql('UPDATE public."Listing" SET rent=6250 WHERE id='+q(listing));
    await visit(staff,detail);
    await send.locator('input[name="confirm"]').check();
    await send.getByRole("button",{name:"Skicka erbjudande",exact:true}).click();
    await awaitValue(appStatus,exact("OFFER_SENT"),"Offer sent");
    const offer=runFixtureSql('SELECT id FROM public."Offer" WHERE "applicationId"='+q(application)+' AND status=\'SENT\'');
    assert.ok(offer);
    const competingAccount = await createAccount("ListingJourneyCompetitor");
    const competingPerson = await admin.from("Person").select("id").eq("email",competingAccount.email).single();
    assert.equal(competingPerson.error,null);
    const parallel = listing+"-parallel", later = listing+"-later";
    const parallelApplication = application+"-parallel", laterApplication = application+"-later";
    runFixtureSql(`
      INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,"publishAt")
      VALUES (${q(parallel)},${q(org)},${q(unit)},'Parallel fixture',${q(parallel)},'Parallel publication in the same round','RENTAL','PUBLISHED',NULL),
             (${q(later)},${q(org)},${q(unit)},'Later fixture',${q(later)},'Scheduled publication in the next round','RENTAL','PUBLISHED',CURRENT_TIMESTAMP+interval '14 days');
      INSERT INTO public."ListingPublication" ("listingId",channel,"publishedAt") VALUES (${q(parallel)},'web',CURRENT_TIMESTAMP);
      INSERT INTO public."Application" (id,"organizationId","listingId",status)
      VALUES (${q(parallelApplication)},${q(org)},${q(parallel)},'OFFER_SENT'),
             (${q(laterApplication)},${q(org)},${q(later)},'UNDER_REVIEW');
      INSERT INTO public."ApplicationMember" ("applicationId","personId",role)
      VALUES (${q(parallelApplication)},${q(competingPerson.data.id)},'MAIN_APPLICANT'),
             (${q(laterApplication)},${q(competingPerson.data.id)},'MAIN_APPLICANT');
      INSERT INTO public."Offer" ("organizationId","listingId","applicationId","personId",status,"expiresAt")
      VALUES (${q(org)},${q(parallel)},${q(parallelApplication)},${q(competingPerson.data.id)},'SENT',CURRENT_TIMESTAMP+interval '1 day');
    `);
    const statusOf = (table, id) => runFixtureSql('SELECT status FROM public."' + table + '" WHERE id='+q(id));
    await visit(other,"/mina-sidor/ansokningar/"+encodeURIComponent(application));
    await other.getByRole("button",{name:"Acceptera erbjudandet",exact:true}).click();
    await other.getByRole("button",{name:"Bekräfta och acceptera",exact:true}).click();
    const contract=await awaitValue(()=>runFixtureSql('SELECT coalesce("contractId",\'\') FROM public."Offer" WHERE id='+q(offer)),v=>Boolean(v),"Accepted offer created contract");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Contract" WHERE "unitId"='+q(unit)),"1");
    assert.equal(Number(runFixtureSql('SELECT rent::text FROM public."Contract" WHERE id='+q(contract))),6250);
    assert.equal(appStatus(),"CONTRACT_SENT");
    const contractStatus=()=>runFixtureSql('SELECT status FROM public."Contract" WHERE id='+q(contract));
    assert.equal(contractStatus(),"SENT_FOR_SIGNING");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Reservation" WHERE "contractId"='+q(contract)+' AND status=\'ACTIVE\''),"1");
    console.log("FAD acceptance application/offer PASS: browser submission, staff review, offer, applicant acceptance, frozen rent and one contract/reservation");
    assert.equal(statusOf("Application",parallelApplication),"UNDER_REVIEW","Reservation leaves competing applications open");
    const competingBrowser = await session(competingAccount,390);
    await visit(competingBrowser,"/mina-sidor/ansokningar/"+encodeURIComponent(parallelApplication));
    await competingBrowser.getByRole("heading",{name:"Erbjudandet har återkallats",exact:true}).waitFor();
    await competingBrowser.getByText(/Ett annat erbjudande för objektet accepterades/).waitFor();
    const signingPath="/admin/avtal/"+encodeURIComponent(contract)+"/signering";
    await visit(staff,signingPath);
    await staff.locator('input[name="source"]').setInputFiles({name:"acceptance-contract.pdf",mimeType:"application/pdf",buffer:createSigningPdfFixture()});
    await staff.getByRole("button",{name:"Publicera signeringsunderlag",exact:true}).click();
    const source=await awaitValue(async()=>{
      const r=await applicant.client.rpc("current_contract_signing_source",{p_contract_id:contract});
      assert.equal(r.error,null);
      return r.data;
    },v=>Boolean(v?.canSign&&v?.documentHash&&v?.versionId),"Applicant sees published signing source");
    await visit(other,"/mina-sidor/avtal/"+encodeURIComponent(contract));
    assert.equal((await other.request.get(app+"/mina-sidor/avtal/"+contract+"/signeringsunderlag/"+source.versionId+"/0")).status(),200);
    assert.equal((await guest.request.get(app+"/mina-sidor/avtal/"+contract+"/signeringsunderlag/"+source.versionId+"/0",{maxRedirects:0})).status()===200,false,"Anonymous signing file denied");
    const appLog = process.env.FADDEBO_E2E_APP_LOG ?? (process.env.RUNNER_TEMP && join(process.env.RUNNER_TEMP,
      `faddebo-next-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}.log`));
    assert.ok(appLog && !process.env.RESEND_API_KEY, "Require a local disabled-email log for signing acceptance");
    const mailOffset = readFileSync(appLog).length;
    const signingRoute = url => url.pathname === "/mina-sidor/avtal/" + contract;
    let lostDelivery = false;
    const dropDelivery = async route => {
      const request = route.request();
      if (!lostDelivery && request.method() === "POST" && request.headers()["next-action"]
          && request.postData()?.includes("request_code")) {
        const response = await route.fetch();
        assert.equal(response.status(),200);
        lostDelivery = true;
        await route.abort("connectionreset");
      } else await route.continue();
    };
    await other.route(signingRoute,dropDelivery);
    try {
      await other.getByRole("button",{name:"Skicka signeringskod",exact:true}).click();
      await other.getByRole("alert").filter({hasText:"Svaret för kodbegäran uteblev"}).waitFor();
      assert.equal(lostDelivery,true);
    } finally { await other.unroute(signingRoute,dropDelivery); }
    const challengeFilter = '"contractId"='+q(contract)+' AND "personId"='+q(person.id);
    const confirmedChallenge = runFixtureSql('SELECT id FROM public."SigningChallenge" WHERE '+challengeFilter+' AND NOT "pendingDelivery"');
    assert.ok(confirmedChallenge,"Delivery confirmation committed before the response was dropped");
    const otp = await awaitValue(() => readFileSync(appLog).subarray(mailOffset).toString().match(/Din engångskod: (\d{6})\b/)?.[1],
      Boolean,"Capture disabled local OTP delivery");
    await visit(other,"/mina-sidor/avtal/"+encodeURIComponent(contract));
    await other.getByRole("button",{name:"Skicka signeringskod",exact:true}).click();
    const code = other.getByLabel("Sexsiffrig signeringskod",{exact:true});
    await code.waitFor();
    assert.equal(await other.locator('input[name="challengeId"]').inputValue(),confirmedChallenge);
    assert.equal(runFixtureSql('SELECT count(*) FROM public."SigningChallenge" WHERE '+challengeFilter),"1");
    assert.equal([...readFileSync(appLog).subarray(mailOffset).toString().matchAll(/Din engångskod: \d{6}\b/g)].length,1);
    await code.fill(otp);
    await other.getByLabel("Jag har läst avtalsfilen och bilagorna och godkänner den här avtalsversionen.",{exact:true}).check();
    await other.getByRole("button",{name:"Verifiera och signera",exact:true}).click();
    await awaitValue(contractStatus,exact("SIGNED"),"Authenticated browser verified the recovered signing code");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."ContractSignature" WHERE "contractId"='+q(contract)),"1");
    assert.equal(contractStatus(),"SIGNED");
    await visit(other,"/mina-sidor/avtal/"+encodeURIComponent(contract));
    await other.getByText("Du har signerat avtalet.",{exact:true}).waitFor();
    await visit(staff,signingPath);
    const finalForm=staff.locator("form").filter({has:staff.getByRole("button",{name:"Kontrasignera avtalet",exact:true})});
    await finalForm.locator('input[name="confirm"]').check();
    await finalForm.getByRole("button",{name:"Kontrasignera avtalet",exact:true}).click();
    await awaitValue(()=>runFixtureSql('SELECT ("landlordCountersignedAt" IS NOT NULL AND "finalDocumentHash" IS NOT NULL)::text FROM public."Contract" WHERE id='+q(contract)),exact("true"),"Countersignature and final document stored");
    await visit(staff,"/admin/avtal?avtal="+encodeURIComponent(contract));
    const activation=staff.locator('form:has(input[name="toStatus"][value="ACTIVE"])');
    await activation.locator('input[name="confirm"]').check();
    await activation.locator('button[type="submit"]').click();
    await awaitValue(contractStatus,exact("ACTIVE"),"Contract activation persisted");
    assert.equal(runFixtureSql('SELECT status FROM public."Unit" WHERE id='+q(unit)),"RENTED");
    assert.equal(runFixtureSql('SELECT status FROM public."Listing" WHERE id='+q(listing)),"COMPLETED");
    assert.equal(runFixtureSql('SELECT status FROM public."Reservation" WHERE "contractId"='+q(contract)),"CONVERTED");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."PersonRole" WHERE "personId"='+q(person.id)+' AND role=\'TENANT\''),"1");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."MoveInCase" WHERE "contractId"='+q(contract)),"1");
    assert.equal(appStatus(),"CLOSED");
    assert.equal(statusOf("Application",parallelApplication),"CLOSED");
    assert.equal(statusOf("Application",laterApplication),"UNDER_REVIEW");
    assert.equal(statusOf("Listing",parallel),"COMPLETED");
    assert.equal(statusOf("Listing",later),"PUBLISHED");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."ListingPublication" WHERE "listingId"='+q(parallel)+' AND "unpublishedAt" IS NOT NULL'),"1");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."ApplicationStatusEvent" WHERE "applicationId"='+q(parallelApplication)+" AND \"toStatus\"='CLOSED'"),"1");
    assert.equal(runFixtureSql('SELECT count(*) FROM public."Notification" WHERE "personId"='+q(competingPerson.data.id)+" AND \"eventType\"='application_closed'"),"1");

    await visit(staff,"/admin/avtal?avtal="+encodeURIComponent(contract));
    await staff.locator("summary").filter({hasText:"Bekräfta inflyttningstid"}).click();
    const movePlan = staff.locator('form:has(input[name="scheduledAt"])');
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0,10);
    await movePlan.locator('input[name="scheduledAt"]').fill(tomorrow + "T14:00");
    await movePlan.getByLabel("Mötesplats").fill("Testkontoret");
    await movePlan.getByLabel("Nästa steg för hyresgästen").fill("Ta med legitimation.");
    await movePlan.getByRole("button",{name:"Bekräfta och visa på Mina sidor",exact:true}).click();
    await awaitValue(() => runFixtureSql('SELECT "meetingPlace" FROM public."MoveInCase" WHERE "contractId"='+q(contract)),
      exact("Testkontoret"),"Move-in place written to the canonical case");
    const contractDetail="/mina-sidor/avtal/"+encodeURIComponent(contract);
    await visit(other,contractDetail);
    await other.getByText("Testkontoret",{exact:true}).waitFor();
    await other.getByText("Ta med legitimation.",{exact:true}).waitFor();
    assert.match(await other.getByRole("region",{name:"Inflyttning",exact:true}).innerText(),/14:00/);
    await staff.locator("summary").filter({hasText:"Slutför inflyttning"}).click();
    const moveInForm = staff.locator('form:has(input[name="intent"][value="move_in"])');
    for (const choice of await moveInForm.getByRole("checkbox").all()) await choice.check();
    await moveInForm.getByRole("button",{name:"Slutför inflyttning",exact:true}).click();
    await awaitValue(() => runFixtureSql('SELECT status FROM public."MoveInCase" WHERE "contractId"='+q(contract)),
      exact("COMPLETED"), "Move-in saved through the staff checklist");
    await visit(other,"/mina-sidor/avtal/"+encodeURIComponent(contract));
    await other.getByText("Du har signerat avtalet.",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log("FAD acceptance leasing PASS: same listing/application/contract, actual PDF publication, verified signature with synthetic delivery, browser countersignature/activation, tenant role, rented unit and one move-in case");

  }finally{for(const context of contexts)await context.close();await browser.close();rmSync(mediaDirectory,{recursive:true,force:true});}
}

export async function verifyGuestMaintenanceReceipt({ app, admin, expireBeforeSubmit = false }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ locale: "sv-SE" });
    const path = origin.origin + "/felanmalan";
    let expiredProof;
    if (expireBeforeSubmit) {
      const key = process.env.APP_ENCRYPTION_KEY;
      assert.match(key ?? "", /^[a-f0-9]{64}$/i, "Use a valid synthetic encryption key for the loopback fixture");
      const brand = process.env.BRAND_SLUG?.trim() || "faddebo";
      await page.route(path, async route => {
        const document = await route.fetch();
        const html = await document.text();
        const operationId = html.match(/name="operationId" value="([a-f0-9-]{36})"/i)?.[1];
        const originalProof = html.match(/recoveryProof\\":\\"(\d{13}\.[a-f0-9]{64})/i)?.[1];
        if (!operationId || !originalProof) return route.fulfill({ response: document });
        const expiry = Date.now() - 60 * 60 * 1000;
        const signature = createHmac("sha256", Buffer.from(key, "hex"))
          .update(JSON.stringify(["guest-maintenance-receipt", brand, operationId, expiry])).digest("hex");
        expiredProof = `${expiry}.${signature}`;
        await route.fulfill({ response: document, body: html.replace(originalProof, expiredProof) });
      }, { times: 1 });
    }
    await page.goto(path, { waitUntil: "networkidle" });
    if (expireBeforeSubmit) assert.ok(expiredProof, "The browser loaded a genuine but expired recovery proof");
    const email = `guest-${randomUUID()}@example.test`;
    const operationId = await page.locator('input[name="operationId"]').inputValue();
    await page.getByLabel("Namn *", { exact: true }).fill("Syntetisk gäst");
    await page.getByLabel("E-post *", { exact: true }).fill(email);
    await page.getByLabel("Telefonnummer *", { exact: true }).fill("0701234567");
    await page.getByLabel("Gatuadress *", { exact: true }).fill("Testgatan 99");
    await page.getByLabel("Ort *", { exact: true }).fill("Teststad");
    await page.getByRole("radio", { name: "Ja", exact: true }).check();
    await page.getByRole("radio", { name: "Gemensamt utrymme" }).check();
    assert.equal(await page.locator('input[name="masterKey"]').count(), 0, "Shared spaces must discard prior consent");
    await page.getByLabel("Beskriv vad som är fel *", { exact: true }).fill("Syntetiskt fel för återhämtningsverifiering.");
    const receipt = async () => {
      const result = await admin.from("PublicIntake").select("maintenanceRequestId,commonArea,requestedMasterKey,masterKeyVerified").eq("operationId", operationId);
      assert.equal(result.error, null);
      return result.data;
    };
    let acknowledgeLost;
    let rejectLost;
    const lost = new Promise((resolve, reject) => { acknowledgeLost = resolve; rejectLost = reject; });
    const loseResponse = async route => {
      const request = route.request();
      if (request.method() !== "POST" || !request.headers()["next-action"] ||
        !request.headers()["content-type"]?.startsWith("multipart/form-data")) return route.continue();
      try {
        const original = await route.fetch();
        assert.equal(original.status(), 200);
        const entries = await receipt();
        assert.equal(entries.length, 1);
        assert.ok(entries[0].maintenanceRequestId);
        assert.equal(entries[0].commonArea, true);
        assert.equal(entries[0].requestedMasterKey, false);
        assert.equal(entries[0].masterKeyVerified, false);
        await route.abort();
        acknowledgeLost(entries[0]);
      } catch (error) {
        await route.abort().catch(() => undefined);
        rejectLost(error);
      }
    };
    await page.route(path, loseResponse);
    await page.getByRole("button", { name: "Skicka felanmälan", exact: true }).click();
    const recorded = await Promise.race([lost, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error("Guest intake POST did not complete")), 20_000);
      timer.unref();
    })]);
    await page.unroute(path, loseResponse);
    const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("faddebo:guest-maintenance") ?? "null"));
    assert.deepEqual(Object.keys(saved).sort(), ["id", "proof"]);
    assert.equal(saved.id, operationId);
    if (expireBeforeSubmit) {
      assert.notEqual(saved.proof, expiredProof, "The refreshed proof was saved before the lost response");
      assert.ok(Number(saved.proof.split(".")[0]) > Date.now());
    }
    const request = await admin.from("MaintenanceRequest").select("requestNumber,masterKeyAllowed").eq("id", recorded.maintenanceRequestId).single();
    assert.equal(request.error, null);
    assert.equal(request.data.masterKeyAllowed, false);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Din felanmälan är registrerad.", exact: true }).waitFor();
    await page.getByText(`Referens: ${request.data.requestNumber}`, { exact: true }).waitFor();
    assert.equal((await receipt()).length, 1);

    // A forged proof cannot recover even a known operation ID.
    await page.evaluate(entry => {
      sessionStorage.setItem("faddebo:guest-maintenance", JSON.stringify({
        id: entry.id, proof: entry.proof.slice(0, -1) + (entry.proof.endsWith("0") ? "1" : "0"),
      }));
    }, saved);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Skicka felanmälan", exact: true }).waitFor();
    await page.waitForFunction(() => sessionStorage.getItem("faddebo:guest-maintenance") === null);
    assert.notEqual(await page.locator('input[name="operationId"]').inputValue(), operationId);
    if (expireBeforeSubmit) console.log("FV-GR-125 browser: an expired tab saved one case and recovered its receipt after losing the response");
  } finally {
    await browser.close();
  }
}
