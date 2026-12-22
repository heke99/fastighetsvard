/** Synthetic form refresh with no network calls or live mutations. */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = await build({
  write: false, bundle: true, jsx: "automatic", define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import {createRoot} from "react-dom/client";
    import {ReviewedDraftForm} from "./src/components/admin/ReviewedDraftForm";
    import {TransferDateFields} from "./src/app/admin/omflyttningar/TransferDateFields";
    const root=createRoot(document.body);
    window.refresh = version => root.render(<>
      {["move","viewing","inspection"].map(id=><ReviewedDraftForm key={id}
        revision={id==="inspection" ? "same inspection" : version} current={"Room "+version}
        submitLabel={"Save "+id} action={async()=>({status:"success"})}>
        <input type="hidden" name="version" value={version}/>
        <input name={id} defaultValue={"Room "+version}/>
      </ReviewedDraftForm>)}
      <TransferDateFields id="transfer" start="2027-02-01" oldId={null} saved={null}
        options={[{id:"A",earliestEndDate:"2027-01-31"},{id:"B",earliestEndDate:"2027-04-30"}]}/>
    </>);
    window.refresh(1);
  ` },
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [320,375,768,1024,1280,1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror",error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const name of ["move","viewing","inspection"]) await page.locator('[name="'+name+'"]').fill("Local draft");
    await page.evaluate(() => window.refresh(2));
    await page.getByRole("alert").first().waitFor();
    for (const name of ["move","viewing","inspection"]) {
      const field = page.locator('[name="'+name+'"]');
      const form = page.locator("form").filter({has:field});
      assert.equal(await field.inputValue(), "Local draft");
      assert.equal(await form.locator("[name=version]").inputValue(), name==="inspection" ? "2" : "1");
      assert.equal(await form.locator("[type=submit]").isDisabled(), name!=="inspection");
    }
    await page.getByRole("button",{name:/Kasta utkastet/}).first().click();
    assert.equal(await page.locator("[name=move]").inputValue(), "Room 2");
    for (const [id,date] of [["A","2027-01-31"],["B","2027-04-30"]]) {
      await page.locator("select").selectOption(id);
      const end=page.locator("[name=approvedEndDate]");
      assert.equal(await end.getAttribute("min"),date);
      assert.equal(await end.inputValue(),date);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Rental drafts passed", width);
  }
} finally { await browser.close(); }
