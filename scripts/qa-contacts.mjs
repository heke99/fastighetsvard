import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

export async function verifyContacts({app, admin, browser, accounts}) {
  assert.equal(new URL(app).hostname,"127.0.0.1");
  const account = accounts.Limited;

  try {
    const context = await browser.newContext({viewport:{width:375,height:812}});
    await context.addCookies([...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:app})));
    const page = await context.newPage();
    const prefix = "qa128-"+randomUUID();
    const emails = Array.from({length:10},(_,i)=>prefix+"-"+i+"@example.invalid");
    const csv = ["Förnamn;Efternamn;E-post;Källsystem;Kundnummer",
      ...emails.map((email,i)=>["Östen","Test",email,prefix,String(i)].join(";"))].join("\n");
    const url = app + "/admin/hyresgaster/import/kontakter";
    for (let run=0;run<2;run++) {
      await page.goto(url,{waitUntil:"networkidle"});
      await page.getByLabel("Kontaktuppgifter i CSV-format").fill(csv);
      await page.getByRole("button",{name:"Granska kontakter"}).click();
      await page.getByText(run ? "10 kontakter, 0 nya." : "10 kontakter, 10 nya.",{exact:false}).waitFor();
      await page.getByRole("button",{name:"Bekräfta och spara kontakter"}).click();
      await page.getByText(run ? "Redan behandlad fil." : "Kontaktimport klar.",{exact:false}).waitFor();
      const people = await admin.from("Person").select("id").in("email",emails);
      assert.equal(people.error,null);
      assert.equal(people.data.length,10);
      for(const table of ["ContractParty","PersonRole"]) {
        const links = await admin.from(table).select("personId").in("personId",people.data.map(p=>p.id));
        assert.equal(links.error,null);
        assert.equal(links.data.length,0);
      }
    }
    assert.equal(await page.locator('nav[aria-label="Sidans plats"] [aria-current=page]').innerText(),'Kontaktimport')
    assert.equal(await page.locator('nav[aria-label="Sidans plats"] a[href="/admin/hyresgaster/import"]').count(),0)
    console.log("QA contact replay and restricted breadcrumb OK")
    const other=await browser.newContext()
    await other.addCookies([...accounts.Contract.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:app})))
    const denied=await other.newPage()
    await denied.goto(url,{waitUntil:"networkidle"})
    assert.equal(new URL(denied.url()).pathname,"/admin")
    console.log("QA contract-only role denied")
    await other.close()
  } finally { }
}
