import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
export async function verifyReopen({app, admin, accounts, browser, db}){
  assert.equal(new URL(app).hostname,'127.0.0.1')
  const tenant=accounts.RoleApplicant, manager=accounts.Manager, staff=accounts.RoleOwner
  const title='K100-'+tenant.id
  const {id:ticket}=await db(admin.from('MaintenanceRequest').select('id').eq('title',title).single())
  const state=async()=>{const r=await db(admin.from('MaintenanceRequest').select('status,followUpRequestedAt').eq('id',ticket).single());return r.status+':'+Boolean(r.followUpRequestedAt)}
  async function tab(account){
    const context=await browser.newContext({viewport:{width:375,height:812}});
    await context.addCookies([...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:app})));
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  }
  try {
    const page=await tab(tenant);
    const detail=app+"/mina-sidor/felanmalan/"+ticket;
    const queue=app+"/admin/felanmalan?status=follow_up";
    await page.goto(detail,{waitUntil:"networkidle"});
    await page.getByRole("heading",{name:new RegExp(title)}).waitFor();
    const body=page.getByLabel("Skriv till förvaltaren");
    await body.fill("Tack för informationen");
    await page.getByRole("button",{name:"Skicka svar",exact:true}).click();
    await page.getByText("Meddelandet skickades.",{exact:true}).waitFor();
    assert.equal(await state(),"CLOSED:false");
    const text="Lampan är fortfarande trasig";
    await body.fill(text);
    await page.getByLabel(/Problemet kvarstår/).check();
    const send=page.getByRole("button",{name:"Begär återöppning",exact:true});
    await send.dblclick();
    await page.getByText(/Din begäran om återöppning har registrerats/).waitFor();
    assert.equal(await state(),"CLOSED:true");
    assert.equal((await db(admin.from("MaintenanceComment").select("id").eq("requestId",ticket).eq("body",text))).length,1)
    assert.equal((await db(admin.from("AuditEvent").select("id").eq("entityId",ticket).eq("action","maintenance_follow_up_requested"))).length,1)
    assert.equal((await db(admin.from("WorkOrder").select("id").eq("requestId",ticket))).length,0)
    console.log("QA K100 tenant double click produced one reply and one audit event");
    const other=await tab(staff);
    await other.goto(app+"/admin/felanmalan?status=all&arende="+ticket,{waitUntil:"networkidle"});
    await other.getByText(/Den boende begärde återöppning/).waitFor();
    assert.equal(await other.locator('select[name="toStatus"]').count(),0);
    assert.equal(await other.getByRole("link",{name:/Begärd återöppning/}).count(),0);
    const owner=await tab(manager);
    await owner.goto(queue,{waitUntil:"networkidle"});
    await owner.getByRole("heading",{name:title,exact:true}).click();
    await owner.getByText(/Den boende begärde återöppning/).waitFor();
    await owner.getByText(text,{exact:true}).waitFor();
    assert.equal(await state(),"CLOSED:true");
    const note="Elektriker undersöker problemet igen";
    await owner.getByLabel("Nästa steg").selectOption("REOPENED");
    await owner.getByLabel(/Kommentar till hyresgästen/).fill(note);
    await owner.getByRole("button",{name:"Uppdatera status",exact:true}).click();
    for(let i=0;i<50 && await state()!=="REOPENED:false";i++) await delay(200);
    assert.equal(await state(),"REOPENED:false");
    await owner.goto(queue,{waitUntil:"networkidle"});
    await owner.getByText(/Förvaltaren ansvarar för dessa begäranden/).waitFor();
    assert.equal(await owner.getByText(title,{exact:true}).count(),0);
    await page.reload({waitUntil:"networkidle"});
    await page.getByText(note,{exact:true}).waitFor();
    assert.equal(await page.getByLabel(/Problemet kvarstår/).count(),0);
    console.log("QA K100 passed: staff restricted, manager reopened, queue cleared and tenant history updated");
  } finally {  }
}
