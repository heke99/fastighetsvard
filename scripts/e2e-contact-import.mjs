import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

export async function verifyContacts({app, admin, createAccount}) {
  assert.equal(new URL(app).hostname,"127.0.0.1");
  const account = await createAccount("ContactBrowser", true);
  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try {
    const context = await browser.newContext({viewport:{width:375,height:812}});
    await context.addCookies([...account.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:app})));
    const page = await context.newPage();
    const prefix = randomUUID();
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
    await page.goto(app+"/admin/meddelanden/leveranser",{waitUntil:"networkidle"});
    await page.getByRole("heading",{name:"Leveranshistorik för portalmejl"}).waitFor();
    assert.equal(await page.getByText(/Historiken kunde inte hämtas/).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    console.log("K01 K13 contact replay and delivery history passed");
  } finally { await browser.close(); }
}
