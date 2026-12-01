import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

/** Real browser/API/database saved-state journeys, synthetic loopback fixtures only. */
export async function verifySavedStateBrowser({ app, admin, createAccount, runFixtureSql }) {
  const origin = new URL(app);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  const account = await createAccount("SavedStateBrowser");
  const person = await admin.from("Person").select("id,organizationId").eq("email",account.email).single();
  assert.ok(!person.error && person.data?.organizationId);
  const {id:personId,organizationId:org}=person.data;
  const prefix="fad-saved-"+randomUUID();
  const q=v=>"'"+String(v).replaceAll("'","''")+"'";
  const listingId=prefix+"-listing";
  runFixtureSql(`
    INSERT INTO public."Property"(id,"organizationId",name,address,city,"publiclyListed")
      VALUES(${q(prefix)},${q(org)},'Saved state fixture','Testgatan 1','Teststad',true);
    INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent,rooms,"hasBalcony")
      VALUES(${q(prefix+"-unit")},${q(org)},${q(prefix)},${q(prefix)},'APARTMENT','PUBLISHED','Testgatan 1','Teststad',5000,2,true);
    INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,status,featured)
      VALUES(${q(listingId)},${q(org)},${q(prefix+"-unit")},${q(prefix)},${q(listingId)},'Synthetic saved state','RENTAL','PUBLISHED',true);
  `);
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const context=await browser.newContext({viewport:{width:375,height:812}});
  const desktop=await browser.newContext({viewport:{width:1440,height:900}});
  const cookies=[...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:origin.origin}));
  await context.addCookies(cookies); await desktop.addCookies(cookies);
  const mobile=await context.newPage(), other=await desktop.newPage();
  const errors=[];
  for(const page of [mobile,other]) page.on("pageerror",error=>errors.push(error.message));
  const route=app+"/lediga-bostader?"+new URLSearchParams({q:prefix,rentMax:"8000",rooms:"2",balcony:"1",featured:"1",sort:"rent_asc"});
  const searches=async()=>{
    const r=await admin.from("SavedSearch").select("id,name,criteria,updatedAt,emailAlerts,smsAlerts")
      .eq("organizationId",org).eq("personId",personId).order("id");
    assert.equal(r.error,null);
    return r.data;
  };
  const favorites=async()=>{
    const r=await admin.from("Favorite").select("listingId").eq("organizationId",org).eq("personId",personId);
    assert.equal(r.error,null);
    return r.data.map(row=>row.listingId);
  };
  const noOverflow=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Page fits actual viewport");
  const navigate=async(page,url)=>{
    const response=await page.goto(url,{waitUntil:"networkidle"});
    assert.equal(response.status(),200);
  };
  const saveButton=page=>page.getByRole("button",{name:"Spara sökning",exact:true});
  const savedButton=page=>page.getByRole("button",{name:"Sökningen är sparad",exact:true});
  const saveResponse=async(page,button)=>{
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/auth/saved-searches"&&r.request().method()==="POST");
    await button.click();
    return response;
  };
  try {
    await Promise.all([navigate(mobile,route),navigate(other,route)]);
    await Promise.all([saveButton(mobile).waitFor(),saveButton(other).waitFor()]);
    // Both tabs are open before either write; the canonical key admits one create.
    const replies=await Promise.all([saveResponse(mobile,saveButton(mobile)),saveResponse(other,saveButton(other))]);
    assert.deepEqual(replies.map(r=>r.status()).sort(),[200,201]);
    const [a,b]=await Promise.all(replies.map(r=>r.json()));
    assert.equal(a.data.id,b.data.id);
    await Promise.all([savedButton(mobile).waitFor(),savedButton(other).waitFor()]);
    let rows=await searches();
    assert.equal(rows.length,1);
    assert.equal(rows[0].id,a.data.id);
    assert.deepEqual(rows[0].criteria,{basePath:"/lediga-bostader",q:prefix,rentMax:"8000",rooms:"2",balcony:"1",featured:"1",sort:"rent_asc"});
    assert.equal(rows[0].emailAlerts,false); assert.equal(rows[0].smsAlerts,false);
    console.log("FAD234 parallel authenticated browser saves created exactly one canonical search");

    // Read the same persisted row at both actual widths; the result link uses
    // the same filters and the saved Swedish labels are visible.
    await Promise.all([navigate(mobile,app+"/mina-sidor/bevakningar"),navigate(other,app+"/mina-sidor/bevakningar")]);
    for(const page of [mobile,other]){
      await page.getByRole("heading",{name:"Sparade sökningar",exact:true}).waitFor();
      const entry=page.getByRole("listitem").filter({has:page.getByRole("link",{name:"Visa träffar",exact:true})});
      assert.equal(await entry.count(),1);
      const text=await entry.innerText();
      assert.match(text,/Hyra till: 8[\s\u00a0]000 kr/);
      assert.match(text,/Balkong/);
      assert.match(text,/Endast utvalda objekt/);
      assert.match(text,/Lägsta hyra först/);
      assert.doesNotMatch(text,/rentMax|basePath/);
      const href=await entry.getByRole("link",{name:"Visa träffar",exact:true}).getAttribute("href");
      const url=new URL(href,app);
      for(const [key,value] of Object.entries(rows[0].criteria)){
        if(key==="basePath")assert.equal(url.pathname,value);else assert.equal(url.searchParams.get(key),value);
      }
      await noOverflow(page);
    }
    const originalId=rows[0].id, originalVersion=rows[0].updatedAt;
    await Promise.all([mobile,other].map(page=>page.getByRole("link",{name:"Ändra namn och filter",exact:true}).click()));
    for(const page of [mobile,other]) await page.getByLabel("Namn på sökningen",{exact:true}).waitFor();
    // Name-only edit keeps the identity and rotates the revision.
    await mobile.getByLabel("Namn på sökningen",{exact:true}).fill("Uppdaterad testbevakning");
    await saveButton(mobile).click();
    await mobile.getByText("Din sökning har sparats.",{exact:true}).waitFor();
    rows=await searches(); assert.equal(rows.length,1); assert.equal(rows[0].id,originalId);
    assert.equal(rows[0].name,"Uppdaterad testbevakning");
    assert.notEqual(rows[0].updatedAt,originalVersion);
    // A real stale browser cannot overwrite the newer value.
    await other.getByLabel("Namn på sökningen",{exact:true}).fill("Inaktuell ändring");
    await saveButton(other).click();
    await other.getByRole("alert").filter({hasText:"Sökningen har ändrats"}).waitFor();
    assert.equal((await searches())[0].name,"Uppdaterad testbevakning");
    await mobile.getByRole("link",{name:"Ändra namn och filter",exact:true}).click();
    const category=mobile.getByLabel("Typ av objekt",{exact:true});
    await category.selectOption("/lokaler");
    assert.equal(await mobile.getByLabel("Minst antal rum",{exact:true}).count(),0);
    await category.selectOption("/lediga-bostader");
    assert.equal(await mobile.getByLabel("Minst antal rum",{exact:true}).inputValue(),"");
    assert.equal(await mobile.getByLabel("Balkong",{exact:true}).isChecked(),false);
    assert.equal(await mobile.getByLabel("Endast utvalda objekt",{exact:true}).isChecked(),true);
    await saveButton(mobile).click();
    await mobile.getByText("Din sökning har sparats.",{exact:true}).waitFor();
    rows=await searches();assert.equal(rows.length,1);assert.notEqual(rows[0].id,originalId);
    assert.equal(rows[0].criteria.featured,"1");
    assert.equal(rows[0].criteria.rooms,undefined);assert.equal(rows[0].criteria.balcony,undefined);
    console.log("FAD121/172/221/234 saved search browser: real stale conflict, category normalization, featured flag, restored link and mobile/desktop labels");

    // A synthetic transport failure must not change the row or move the
    // unrelated controls within the saved-search card.
    const entry=mobile.getByRole("listitem").filter({has:mobile.getByRole("link",{name:"Visa träffar",exact:true})});
    const layout=()=>entry.evaluate(el=>Array.from(el.querySelectorAll("a")).map(a=>{
      const outer=el.getBoundingClientRect(),r=a.getBoundingClientRect();
      return [r.x-outer.x,r.y-outer.y,r.width,r.height];
    }));
    const before=await layout();
    const failDelete=async r=>r.request().method()==="DELETE"?r.fulfill({status:503,json:{error:{code:"fixture_failure"}}}):r.continue();
    await mobile.route("**/api/auth/saved-searches?**",failDelete);
    await entry.getByRole("button",{name:"Ta bort",exact:true}).click();
    await mobile.getByText("Bevakningen kunde inte tas bort. Försök igen.",{exact:true}).waitFor();
    assert.deepEqual(await layout(),before);
    assert.equal((await searches()).length,1);
    await mobile.unroute("**/api/auth/saved-searches?**",failDelete);
    await entry.getByRole("button",{name:"Ta bort",exact:true}).click();
    await mobile.getByText("Du har inga sparade sökningar.",{exact:true}).waitFor();
    assert.equal((await searches()).length,0);
    console.log("FAD022/230 saved search deletion failure/retry preserved unrelated controls and persisted state");

    // A valid 200 with a contradictory explicit-set receipt is still a failure.
    await navigate(mobile,app+"/annons/"+listingId);
    const wrong=async r=>r.request().method()==="POST"?r.fulfill({status:200,json:{favorite:false}}):r.continue();
    await mobile.route("**/api/auth/favorites",wrong);
    await mobile.getByRole("button",{name:"Spara som favorit",exact:true}).click();
    await mobile.getByRole("alert").filter({hasText:"Kunde inte uppdatera favoriten"}).waitFor();
    assert.deepEqual(await favorites(),[]);
    assert.equal(await mobile.getByRole("button",{name:"Spara som favorit",exact:true}).getAttribute("aria-pressed"),"false");
    await mobile.unroute("**/api/auth/favorites",wrong);
    await mobile.getByRole("button",{name:"Spara som favorit",exact:true}).click();
    await mobile.getByRole("button",{name:"Ta bort favorit",exact:true}).waitFor();
    assert.deepEqual(await favorites(),[listingId]);
    await navigate(mobile,app+"/mina-sidor/favoriter");
    assert.equal(await mobile.locator('a[href="/annons/'+listingId+'"]').count()>0,true);
    runFixtureSql(`UPDATE public."Listing" SET status='PAUSED' WHERE id=${q(listingId)};`);
    await mobile.reload({waitUntil:"networkidle"});
    await mobile.getByRole("heading",{name:"Otillgängliga favoriter",exact:true}).waitFor();
    await mobile.getByRole("button",{name:"Ta bort favorit",exact:true}).click();
    await mobile.getByText("Du har inga sparade favoriter.",{exact:true}).waitFor();
    assert.deepEqual(await favorites(),[]);
    await noOverflow(mobile);
    assert.deepEqual(errors,[]);
    console.log("FAD021/061/162 favorites browser: contradictory receipt, retry, persisted detail-to-portal state and unavailable removal");
  } finally {await desktop.close();await context.close();await browser.close();}
  // The caller destroys the disposable isolated stack; no hosted test writes.
}
