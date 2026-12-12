import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import sharp from "sharp";

/** Two real authenticated property-scoped staff accounts, disposable CI only.
 * Account A and B may create and manage listings for their own property, never
 * each other's drafts or media. A third organization is an explicit negative.
 */
export async function verifyOwnerIsolation({app,admin,createAccount,runFixtureSql}) {
  const origin=new URL(app);
  assert.equal(origin.protocol,"http:");assert.equal(origin.hostname,"127.0.0.1");
  const accounts=[await createAccount("ScopedOwnerA"),await createAccount("ScopedOwnerB")];
  const users=await Promise.all(accounts.map(a=>admin.from("User").select("id,organizationId").eq("email",a.email).single()));
  for(const u of users)assert.equal(u.error,null);
  const org=users[0].data.organizationId;
  assert.ok(org);assert.equal(users[1].data.organizationId,org);
  const p="fad-owner-"+randomUUID(),q=v=>"'"+String(v).replaceAll("'","''")+"'";
  const foreignOrg=p+"-other-org";
  const fixtures=[{property:p+"-a",unit:p+"-unit-a",org,token:p+"-private-a"},
    {property:p+"-b",unit:p+"-unit-b",org,token:p+"-private-b"},
    {property:p+"-c",unit:p+"-unit-c",org:foreignOrg,token:p+"-private-c"}];
  const role=runFixtureSql('SELECT id FROM public."Role" WHERE slug='+q("property-owner")+' AND "organizationId" IS NULL');
  assert.ok(role);
  runFixtureSql('BEGIN; INSERT INTO public."Organization"(id,name,"legalName") VALUES('+[q(foreignOrg),q(p),q(p)].join(",")+');'+
    'INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES('+[q(foreignOrg),q(p),q(p+"-brand"),q(p),"true"].join(",")+');'+
    fixtures.map(x=>'INSERT INTO public."Property"(id,"organizationId",name,address,city,"publiclyListed") VALUES('+[q(x.property),q(x.org),q(x.token),q("Testgatan 1"),q("Teststad"),"false"].join(",")+');'+
      'INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent) VALUES('+[q(x.unit),q(x.org),q(x.property),q(x.unit),q("APARTMENT"),q("NOT_PUBLISHED"),q("Testgatan 1"),q("Teststad"),"5000"].join(",")+');').join("")+
    users.map((u,i)=>'INSERT INTO public."UserRole"("userId","roleId","propertyId") VALUES('+[q(u.data.id),q(role),q(fixtures[i].property)].join(",")+');').join("")+
    'COMMIT;');
  const bytes=await sharp({create:{width:64,height:48,channels:3,background:"#72a9c1"}}).png().toBuffer();
  const foreign=fixtures[2];foreign.listing=p+"-foreign-listing";foreign.media=p+"-foreign-image";
  const storageKey=foreignOrg+"/"+foreign.unit+"/image/"+foreign.media+".png";
  runFixtureSql('INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,status,rent) VALUES('+[q(foreign.listing),q(foreignOrg),q(foreign.unit),q(foreign.token),q(foreign.listing),q(foreign.token+" description"),q("RENTAL"),q("DRAFT"),"5000"].join(",")+');');
  assert.equal((await admin.storage.from("listing-media").upload(storageKey,bytes,{contentType:"image/png"})).error,null);
  assert.equal((await admin.rpc("append_listing_media",{p_organization_id:foreignOrg,p_unit_id:foreign.unit,p_media_id:foreign.media,p_kind:"IMAGE",p_storage_key:storageKey})).error,null);
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const contexts=[],errors=[];
  async function session(account){
    const c=await browser.newContext({viewport:{width:390,height:844},locale:"sv-SE",timezoneId:"Europe/Stockholm"});
    contexts.push(c);await c.addCookies([...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:origin.origin})));
    const page=await c.newPage();page.on("pageerror",e=>errors.push(e.message));return page;
  }
  async function visit(page,path){const r=await page.goto(app+path,{waitUntil:"networkidle"});assert.equal(r?.status(),200,path);}
  async function until(fn,predicate,message){
    const deadline=Date.now()+45000;let v;
    do{v=await fn();if(predicate(v))return v;await new Promise(r=>setTimeout(r,200));}while(Date.now()<deadline);
    assert.fail(message+"; observed "+String(v));
  }
  const pages=await Promise.all(accounts.map(session));
  try{
    for(let i=0;i<2;i++){
      const me=fixtures[i],other=fixtures[1-i],page=pages[i],account=accounts[i];
      const ctx=await account.client.rpc("current_user_context");
      assert.equal(ctx.error,null);
      assert.equal(ctx.data.organizationId,org);
      assert.ok(ctx.data.roleSlugs.includes("property-scoped-staff"));
      assert.ok(!ctx.data.roleSlugs.includes("superadmin"));
      assert.equal(ctx.data.propertyPermissions.length,1);
      assert.equal(ctx.data.propertyPermissions[0].propertyId,me.property);
      assert.ok(ctx.data.propertyPermissions[0].permissions.includes("listings:create"));
      assert.ok(!ctx.data.permissions.includes("*"));
      const search=await page.request.get(app+"/admin/annonser/objektsok?q="+encodeURIComponent(p));
      assert.equal(search.status(),200);
      const choices=await search.json();
      assert.deepEqual(choices.items.map(x=>x.id),[me.unit],"Only own unit may be selected");
      assert.ok(!JSON.stringify(choices).includes(other.unit));
      assert.ok(!JSON.stringify(choices).includes(foreign.unit));
      await visit(page,"/admin/annonser?vy=ny&objekt="+encodeURIComponent(me.unit));
      await page.locator('select[name="unitId"]').selectOption(me.unit);
      await page.locator('select[name="category"]').selectOption("RENTAL");
      await page.locator('input[name="title"]').fill(me.token);
      await page.locator('textarea[name="description"]').fill(me.token+" synthetic private description");
      await page.locator('input[name="rent"]').fill("5000");
      await page.locator('input[name="contactEmail"]').fill("owner-ci@example.invalid");
      await page.getByLabel("Bilder på objektet",{exact:true}).setInputFiles({name:"owner.png",mimeType:"image/png",buffer:bytes});
      await page.getByRole("button",{name:"Skapa annons (utkast)",exact:true}).click();
      const filter='"organizationId"='+q(org)+' AND "unitId"='+q(me.unit)+' AND title='+q(me.token);
      me.listing=await until(()=>runFixtureSql('SELECT id FROM public."Listing" WHERE '+filter),Boolean,"Own draft saved");
      assert.equal(runFixtureSql('SELECT count(*) FROM public."Listing" WHERE '+filter),"1");
      me.media=await until(()=>runFixtureSql('SELECT id FROM public."UnitMedia" WHERE "unitId"='+q(me.unit)),Boolean,"Own image saved");
      await page.getByRole("link",{name:"Fortsätt redigera och publicera",exact:true}).waitFor();
      console.log("FAD owner isolation creation PASS: scoped owner "+i+" created own listing and actual image");
    }
    for(let i=0;i<2;i++){
      const me=fixtures[i],page=pages[i],account=accounts[i];
      await visit(page,"/admin/annonser?hantera="+encodeURIComponent(me.listing));
      await page.getByRole("region",{name:"Redigera annons",exact:true}).waitFor();
      const own=await page.request.get(app+"/api/media/annons/"+me.media);
      assert.equal(own.status(),200);assert.deepEqual(Buffer.from(await own.body()),bytes);
      for(const forbidden of [fixtures[1-i],foreign]){
        for(const path of ["/admin/annonser?hantera="+encodeURIComponent(forbidden.listing),"/admin/annonser/"+encodeURIComponent(forbidden.listing)+"/forhandsvisning"]){
          const res=await page.goto(app+path,{waitUntil:"networkidle"});assert.ok([200,404].includes(res?.status()));
          await page.getByRole("heading",{name:"Sidan kunde inte hittas",exact:true}).waitFor();
          assert.equal(await page.getByRole("region",{name:"Redigera annons",exact:true}).count(),0);
          assert.ok(!(await page.content()).includes(forbidden.token),"Private listing contents absent");
        }
        for(const suffix of ["","?w=480"]){
          const res=await page.request.get(app+"/api/media/annons/"+forbidden.media+suffix);
          assert.equal(res.status(),404);assert.equal((await res.body()).length,0);
        }
        const denied=await account.client.rpc("change_listing_status",{p_listing_id:forbidden.listing,p_expected_status:"DRAFT",p_to_status:"PUBLISHED"});
        assert.ok(denied.error,"Direct unauthorized publish denied");
        assert.equal(runFixtureSql('SELECT status FROM public."Listing" WHERE id='+q(forbidden.listing)),"DRAFT");
      }
      console.log("FAD owner isolation denial PASS: scoped owner "+i+" denied other property and organization draft, preview, original/variant image and direct publish");
    }
    assert.deepEqual(errors,[]);
  }finally{for(const context of contexts)await context.close();await browser.close();}
  // The enclosing CI destroys every synthetic row and file. No hosted writes.
}
