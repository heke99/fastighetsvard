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
    import {ImportJobProgress, ImportPersonAccess, ImportResultTable} from "./src/app/admin/hyresgaster/import/ImportJobProgress";
    import {ActionForm} from "./src/components/admin/ActionForm";
    window.attempts = [];
    window.controls = [];
    async function send(prev,form) {
      window.attempts.push(form.get("operationId"));
      if(window.attempts.length===2) throw Error("offline");
      return {status:"success",message:"Klart",data:{nextOperationId:"B"}};
    }
    createRoot(document.querySelector("main")).render(<>
      <ActionForm initialOperationId="A" submitLabel="Bjud in" action={send}><input type="hidden" name="personId" value="one"/></ActionForm>
      <CreateCoApplicantInviteForm applicationId="synthetic"/>
      <EmailChangeForm currentEmail="local@example.invalid"/>
      <section id="no-person-access"><ImportResultTable results={[{row:1,status:"created",personId:"hidden",message:"E-post behöver bekräftas"}]}/></section>
      <ImportPersonAccess.Provider value={true}>
      <ImportWizard/>
      <ImportJobProgress initialJob={{id:"synthetic",status:"RUNNING",totalRows:70,processedRows:50,successRows:47,errorRows:3,skippedRows:0,complete:false,rowResults:[],retainedUntil:"2030-01-01T10:00:00Z"}}/>
      </ImportPersonAccess.Provider>
    </>);
  `},
  plugins:[{name:"isolated-forms",setup(builder){
    builder.onResolve({filter:/^(next\/link|\.\/coapplicant-actions|\.\/email-actions|\.\/review-source-action|\.\.\/\.\.\/actions)$/},({path})=>({path,namespace:"stub"}));
    builder.onLoad({filter:/.*/,namespace:"stub"},()=>({contents:`
      export default function Link(){return null}
      export async function createCoApplicantInvite(){return {status:"success",code:"only-for-A",message:"Skapad"}}
      export async function acceptCoApplicantInvite(){throw Error("unexpected")}
      export async function requestEmailChange(){return {status:"success",message:"Bekräfta adressen"}}
      export async function previewImportAction(prev,form){
        if(form.get("csv").includes("X999")) return {status:"success", data:{
          csv:form.get("csv"),previewProof:"replay",results:[{row:1,status:"created",message:"OK – ny person skapas."},{row:2,status:"skipped",message:"Redan registrerad."}]
        }};
        return {status:"success",data:{csv:form.get("csv"),previewProof:"x",results:[{row:1,status:"error",message:"Fel"}]}}}
      export async function reviewImportSourceAction(){throw Error("unexpected")}
      export async function runImportAction(previous,form) {
        if(form.get("previewProof")==="replay") return {status:"success",data:{
          previewProof:"replay",previouslyCompleted:true,job:{
            id:"same-source",status:"COMPLETED_WITH_ERRORS",complete:true,totalRows:2,processedRows:2,
            successRows:1,errorRows:1,skippedRows:0,rowResults:[
              {row:1,status:"error",message:"Objektet finns inte."},
              {row:2,status:"created",message:"Avtal skapat. E-post behöver bekräftas.",personId:"synthetic-A"}
            ]}
        }};
        const job={...previous.data.job};
        const command=form.get("command");
        window.controls.push([command,form.get("expectedOffset")]);
        if(command==="pause") job.pausedAt="2029-12-30T10:00:00Z";
        else if(command==="stop") Object.assign(job,{status:"FAILED",complete:true,pausedAt:null,finishReason:"operator"});
        else if(command==="delete_source") job.retainedUntil=null;
        else throw Error("unexpected");
        return {status:"success", data:{job}};
      }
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
  await button("Pausa efter pågående del").click();
  await page.getByText(/Pausad. 50 av 70/).waitFor();
  await button("Avsluta importen").click();
  await button("Tillbaka").click();
  assert.equal(await button("Fortsätt importen").count(),1);
  await button("Avsluta importen").click();
  await button("Bekräfta avslut").click();
  await page.getByText(/Underlaget finns kvar till/).waitFor();
  assert.equal(await button("Fortsätt importen").count(),0);
  await button("Radera källunderlaget").click();
  await button("Bekräfta radering av underlaget").click();
  await page.getByText(/Det sparade underlaget har raderats/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.controls),[["pause","50"],["stop","50"],["delete_source","50"]]);
  await page.locator("#csv").fill("Förnamn;Efternamn;Objekt;Start;Hyra\nTest;Namn;X999;2027-01-01;8000\nTest;Annan;A;2027-01-01;8000");
  await button("2. Förhandsgranska").click();
  await page.getByText("OK – ny person skapas.",{exact:true}).waitFor();
  await button("3. Kör import").click();
  await page.getByText("Objektet finns inte.",{exact:true}).waitFor();
  assert.equal(await page.getByText("OK – ny person skapas.",{exact:true}).count(),0);
  assert.equal(await page.locator("#no-person-access a").count(),0);
  assert.equal(await page.getByRole("link",{name:"Kontrollera kontaktadress"}).getAttribute("href"),"/admin/hyresgaster/synthetic-A#konto");
  assert.equal(await page.getByRole("link",{name:"Granska felrader igen"}).getAttribute("href"),"/admin/hyresgaster/import?jobb=same-source");
  assert.deepEqual(errors,[]);
  console.log("K24–29, K43, K48, K51, K117 passed in isolated Chromium.");
} finally { await browser.close(); }
