/** Synthetic local browser test. No network, server actions or external transport. */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";

const bundle = await build({
  write: false, bundle: true, jsx: "automatic",
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import {createRoot} from "react-dom/client";
    import {MailTrialForm} from "./src/app/admin/meddelanden/prov/MailTrialForm";
    const root = createRoot(document.querySelector("main"));
    const rows = Array.from({length:51}, (_,i) => ({
      id:"id-"+i, name:"Test", email:"row-"+i+"@example.invalid", optional:i!==1,
      portal:i===3, shared:i===0, imports:["batch"], homes:[
        {property:i%2 ? "A" : "B", building:"1", label:"Hus 1", address:"Testgatan"}
      ]
    }));
    window.run = person => root.render(<MailTrialForm key={person ?? "all"} person={person}
      queueEnabled={false} audienceKey="synthetic" rows={person ? rows.filter(r=>r.id===person) : rows}/>);
    window.run(null);
  ` },
  plugins: [{ name: "no-network", setup(b) {
    b.onResolve({ filter: /^(next\/link|\.\/actions)$/ }, ({path})=>({path,namespace:"stub"}));
    b.onLoad({filter:/.*/,namespace:"stub"},()=>({loader:"tsx",resolveDir:process.cwd(),contents:`
      export default function Link(props){return <a {...props}/>;}
      export async function simulateTrial(input){
        window.sent=input.ids;
        return {confirmed:false, email:1, portal:0, shared:0, optedOut:0, missingAccount:0, snapshot:"test"};
      }
    `}));
  }}],
});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
try {
  const page = await browser.newPage({viewport:{width:375,height:740}});
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  page.setDefaultTimeout(3000);
  await page.setContent("<main></main>");
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const click = name => page.getByRole("button",{name,exact:true}).click();
  await click("Markera sidan (25)");
  await click("Nästa");
  await page.getByRole("checkbox").first().check();
  await page.getByText(/26 markerade av 51 träffar. 1 på sidan och 25 på andra sidor/).waitFor();
  await click("Visa bara markerade");
  await click("Nästa");
  await click("Avmarkera sidan (1)");
  await page.getByText(/25 markerade av 51 träffar. 25 på sidan/).waitFor();
  await click("Visa alla träffar");
  await click("Markera alla träffar (51)");
  await page.getByText(/51 markerade av 51 träffar/).waitFor();
  await page.locator("select").first().selectOption("building:A:1");
  await page.getByText(/0 markerade av 25 träffar/).waitFor();
  await click("Markera alla träffar (25)");
  await page.getByLabel("Sök testperson").fill("row-3@");
  await page.getByText(/0 markerade av 1 träffar/).waitFor();
  await page.getByRole("checkbox").check();
  await page.getByLabel("Rubrik").fill("Test");
  await page.getByLabel("Meddelande").fill("Test");
  await click("Granska provet");
  await page.getByText("Förhandsgranskning").waitFor();
  assert.deepEqual(await page.evaluate(()=>window.sent),["id-3"]);
  await page.evaluate(()=>window.run("id-1"));
  await page.getByText("Låst testmottagare").waitFor();
  assert.equal(await page.getByRole("checkbox").isDisabled(),true);
  assert.match(await page.locator("main").textContent(),/row-1@example.invalid/);
  assert.deepEqual(errors,[]);
  console.log("K09, K11, K12 passed with 51 synthetic rows in isolated Chromium.");
} finally {
  await browser.close();
}
