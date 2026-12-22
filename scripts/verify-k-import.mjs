/** Synthetic form interactions only. Never connect to a real account or provider. */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = await build({
  write:false,bundle:true,jsx:"automatic",
  stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {CreateCoApplicantInviteForm} from "./src/app/(portal)/mina-sidor/ansokningar/CoApplicantForms";
    import {EmailChangeForm} from "./src/app/(portal)/mina-sidor/profil/EmailChangeForm";
    import {ImportWizard} from "./src/app/admin/hyresgaster/import/ImportWizard";
    import {ActionForm} from "./src/components/admin/ActionForm";
    window.attempts = [];
    async function send(prev,form) {
      window.attempts.push(form.get("operationId"));
      if(window.attempts.length===2) throw Error("offline");
      return {status:"success",message:"Klart",data:{nextOperationId:"B"}};
    }
    createRoot(document.querySelector("main")).render(<>
      <ActionForm initialOperationId="A" submitLabel="Bjud in" action={send}><input type="hidden" name="personId" value="one"/></ActionForm>
      <CreateCoApplicantInviteForm applicationId="synthetic"/>
      <EmailChangeForm currentEmail="local@example.invalid"/>
      <ImportWizard/>
    </>);
  `},
  plugins:[{name:"isolated-forms",setup(builder){
    builder.onResolve({filter:/^(next\/link|\.\/coapplicant-actions|\.\/email-actions|\.\/review-source-action|\.\.\/\.\.\/actions)$/},({path})=>({path,namespace:"stub"}));
    builder.onLoad({filter:/.*/,namespace:"stub"},()=>({contents:`
      export default function Link(){return null}
      export async function createCoApplicantInvite(){return {status:"success",code:"only-for-A",message:"Skapad"}}
      export async function acceptCoApplicantInvite(){throw Error("unexpected")}
      export async function requestEmailChange(){return {status:"success",message:"Bekräfta adressen"}}
      export async function previewImportAction(prev,form){return {status:"success",data:{csv:form.get("csv"),previewProof:"x",results:[{row:1,status:"error",message:"Fel"}]}}}
      export async function reviewImportSourceAction(){throw Error("unexpected")}
      export async function runImportAction(){throw Error("unexpected")}
    `}));
  }}],
});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror",error=>errors.push(error.message));
  page.setDefaultTimeout(4000);
  await page.setContent("<main></main>");
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const button = name=>page.getByRole("button",{name,exact:true});
  await button("Bjud in").click();
  await page.getByText("Klart",{exact:true}).waitFor();
  await button("Bjud in").click();
  await page.getByText(/Åtgärden kunde inte bekräftas/).waitFor();
  await button("Bjud in").click();
  await page.getByText("Klart",{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.attempts),["A","B","B"]);
  const co = page.getByLabel("Medsökandens e-postadress");
  await co.fill("a@example.invalid");
  await button("Skapa inbjudningskod").click();
  await button("Kopiera Inbjudningskod").waitFor();
  await co.fill("b@example.invalid");
  assert.equal(await button("Kopiera Inbjudningskod").count(),0);
  assert.equal(await page.locator("input[readonly]").count(),0);
  const email = page.locator("#newEmail");
  await email.fill("a@example.invalid");
  await button("Begär verifierat adressbyte").click();
  await page.getByText("Bekräfta adressen").waitFor();
  await email.fill("b@example.invalid");
  assert.equal(await page.getByText("Bekräfta adressen").count(),0);
  const raw="Förnamn;Efternamn;Objekt;Start;Hyra;Adresskolumn\nÅsa;Öberg;1;2027-01-01;8000;test@example.invalid";
  const file={name:"source.csv",mimeType:"text/csv",buffer:Buffer.from(raw,"latin1")};
  await page.locator("#csv-file").setInputFiles(file);
  await page.getByText(/Kontrollera teckenkodningen/).waitFor();
  await page.getByLabel(/Teckenkodning för nästa fil/).selectOption("windows-1252");
  await page.locator("#csv-file").setInputFiles(file);
  await page.locator("#map-email").waitFor();
  assert.equal(await page.locator("#csv").inputValue(),raw);
  assert.equal(await button("2. Förhandsgranska").isDisabled(),true);
  await page.locator("#map-email").selectOption("Adresskolumn");
  await button("2. Förhandsgranska").click();
  await page.getByText(/Inga körbara rader/).waitFor();
  assert.equal(await button("3. Kör import").count(),0);
  await page.locator("#csv").fill(raw.replace("8000","9000"));
  await page.getByText(/Innehållet har ändrats/).waitFor();
  assert.equal(await page.locator("#map-email").inputValue(),"Adresskolumn");
  assert.deepEqual(errors,[]);
  console.log("K24–26, K28, K48, K51, K117 passed in isolated Chromium.");
} finally { await browser.close(); }
