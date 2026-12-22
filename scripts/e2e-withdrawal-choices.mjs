/** Synthetic form submission. No customer data or remote service is involved. */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = await build({
  write: false, bundle: true, jsx: "automatic", define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
  plugins: [{name:"stub-withdrawal",setup(builder) {
    builder.onResolve({filter:/^\.\.\/actions$/}, () => ({path:"withdrawal", namespace:"stub"}));
    builder.onLoad({filter:/.*/,namespace:"stub"}, () => ({contents:`
      export async function withdrawApplicationAction(_, data) {
        window.calls.push(Array.from(data.entries()));
        if (window.calls.length === 1) throw Error("Receipt lost");
        return { status:"success", message:"Återkallad" };
      }
    `}));
  }}],
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import {createRoot} from "react-dom/client";
    import {WithdrawApplicationForm} from "./src/app/(portal)/mina-sidor/ansokningar/[id]/WithdrawApplicationForm";
    window.calls=[];
    createRoot(document.body).render(<WithdrawApplicationForm applicationId="app" initialOperationId="test"
      viewings={[{id:"A",status:"BOOKED",version:1,startsAt:"2027-01-02T12:00:00"},
        {id:"B",status:"WAITLISTED",version:2,startsAt:"2027-01-03T12:00:00"}]}/>);
  ` },
});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for (const width of [320,375,768,1024,1280,1440]) {
    const page = await browser.newPage({viewport:{width,height:900}});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.locator("summary").click();
    const submit=page.getByRole("button",{name:"Bekräfta återkallelse"});
    await page.getByLabel("Behåll bokningen").check();
    await submit.click();
    assert.equal(await page.evaluate(()=>window.calls.length),0);
    await page.getByLabel("Lämna kön").check();
    await submit.click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByLabel("Behåll bokningen").isChecked(),true);
    assert.equal(await page.getByLabel("Lämna kön").isChecked(),true);
    await submit.click();
    await page.getByRole("status").waitFor();
    const calls=await page.evaluate(()=>window.calls);
    assert.equal(calls.length,2);
    assert.deepEqual(calls[0],calls[1]);
    assert.deepEqual(calls[0].filter(([key])=>key.startsWith("choice-")),[["choice-A","keep"],["choice-B","cancel"]]);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log("Withdrawal choices passed",width);
  }
} finally { await browser.close(); }
