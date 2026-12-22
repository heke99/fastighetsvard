/** Synthetic component regressions, no network or access to a live account. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { chromium } from "playwright";
import { build } from "esbuild";

const bundle = await build({
  write:false, bundle:true, jsx:"automatic",
  stdin:{loader:"tsx", resolveDir:process.cwd(), contents:`
    import {createRoot} from "react-dom/client";
    import {AdminSectionHeading} from "./src/components/admin/AdminSectionHeading";
    import {AdminNav} from "./src/app/admin/AdminNav";
    import {PortalNav} from "./src/app/(portal)/mina-sidor/PortalNav";
    import {ApplicationComparison} from "./src/components/admin/ApplicationComparison";
    import {GuestSaveSearchLink} from "./src/components/GuestSaveSearchLink";
    import {SaveSearchButton} from "./src/components/SaveSearchButton";
    const root = createRoot(document.querySelector("main"));
    const criteria = {basePath:"/lediga-bostader", rentMax:"8000"};
    window.renderPage = (page, guest) => root.render(<>
      <ApplicationComparison applications={Array.from({length:10}, (_,i)=>({
        id:page+"-"+i, name:"Alex Test", listing:"Test", href:"/"+page+"-"+i,
        status:"SUBMITTED", monthlyIncome:null, employment:null, submittedDate:"2026-01-01"
      }))}/>
      {guest ? <GuestSaveSearchLink criteria={criteria} searchHref="/lediga-bostader?rentMax=8000"/> :
        <SaveSearchButton criteria={criteria} initiallySaved/>}
    </>);
    window.renderNav = (mode) => root.render(mode === "admin" ? <AdminNav permissions={["*"]}/> :
      <PortalNav key={mode} isTenant={mode==="tenant"} former={mode==="former"} upcoming={mode==="upcoming"} unreadCount={101}/>);
    window.renderSection = id => root.render(<>
      <header id="admin-header" style={{height:210,top:0,position:innerWidth>=1024?"sticky":"static"}}/>
      <div style={{height:1800}}/>
      <AdminSectionHeading id={id}>Synkjobb</AdminSectionHeading>
      <div style={{height:1800}}/>
    </>);
    window.renderPage(1, true);
  `},
  plugins:[{name:"isolated-next",setup(build) {
    build.onResolve({filter:/^next\/(navigation|link)$/}, ({path})=>({path,namespace:"stub"}));
    build.onLoad({filter:/.*/,namespace:"stub"},()=>({loader:"tsx",resolveDir:process.cwd(),contents:
      'export const usePathname = () => "/admin/ansokningar"; export const useRouter = () => ({refresh(){}}); export default function Link(props){return <a {...props}/>;}'}));
  }}],
});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  await page.setContent('<form id="listing-filters"><input name="rentMax" type="number" step="0.01" value="8000"/></form><main/>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const rent = page.locator("input[name=rentMax]");
  const guest = page.getByText("Logga in för att spara sökningen");
  await guest.waitFor();
  await rent.fill("6800");
  await page.getByText(/Ändringar ej tillämpade/).waitFor();
  assert.equal(await guest.count(),0);
  await rent.fill("8000");
  await guest.waitFor();
  await page.evaluate(()=>window.renderPage(1,false));
  const saved = page.getByText("Sökningen är sparad");
  await saved.waitFor();
  await rent.fill("6800");
  await page.getByText(/Ändringar ej tillämpade/).waitFor();
  assert.equal(await saved.count(),0);
  await rent.fill("8000");
  await saved.waitFor();
  const open = page.getByText(/Jämför ansökningar på/);
  await open.click();
  const boxes = page.getByRole("checkbox");
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByText(/Visa jämförelse/).click();
  await page.locator('article a[href="/1-1"]').waitFor();
  await boxes.nth(1).uncheck();
  await boxes.nth(2).check();
  assert.equal(await page.locator("article").count(),0);
  for (const n of [1,3]) await boxes.nth(n).check();
  assert.equal(await page.locator("input:disabled").count(),6);
  await page.evaluate(()=>window.renderPage(2,false));
  await open.click();
  assert.equal(await page.locator("input:checked, input:disabled, article").count(),0);
  assert.equal(await boxes.count(),10);
  await page.getByRole("checkbox",{name:/2-9/}).check();
  const source = "src/app/globals.css";
  const { css } = await postcss([tailwindcss()]).process(await readFile(source,"utf8"),{from:source});
  await page.addStyleTag({content:css});
  for (const width of [320,375,768,1024,1280,1440]) {
    await page.setViewportSize({width,height:840});
    for (const mode of ["applicant","tenant","former","upcoming","admin"]) {
      await page.evaluate(m=>window.renderNav(m),mode);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const toggle = page.getByRole("button",{name:mode==="admin" ? "Adminmeny" : "Meny för Mina sidor"});
      if(width < 1024) await toggle.click();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true, mode+" "+width);
      const overflow = await page.locator("nav a:visible").evaluateAll(links=>links.filter(link=>link.scrollWidth > link.clientWidth+1).map(link=>link.textContent));
      assert.deepEqual(overflow,[],mode+" "+width);
      if(width < 1024) {
        await page.keyboard.press("Escape");
        assert.equal(await toggle.evaluate(el=>document.activeElement===el),true);
      } else if(mode==="admin") {
        await page.getByRole("button",{name:"Fäll ihop adminmenyn"}).click();
        const active = page.locator('nav a[aria-current="page"]');
        assert.equal(await active.getAttribute("title"),"Ansökningar");
        await page.getByRole("button",{name:"Systeminställningar"}).click();
        assert.equal(await active.isVisible(),false);
        await page.getByRole("link",{name:"Webhooks"}).waitFor();
        const icons = await page.locator("nav a svg path").evaluateAll(paths=>paths.map(p=>p.getAttribute("d")));
        assert.ok(icons.every(Boolean));
        assert.equal(new Set(icons).size,icons.length);
      }
    }
  }
  // Simulate a streamed heading that was absent when the browser processed the fragment.
  for (const width of [320,375,1280]) {
    await page.setViewportSize({width,height:844});
    await page.evaluate(() => {
      window.scrollTo(0,0);
      history.replaceState(null,"","#synklogg");
      document.activeElement?.blur();
      window.renderSection("synklogg");
    });
    await page.locator("#synklogg:focus").waitFor();
    const box = await page.locator("#synklogg").boundingBox();
    const header = await page.locator("#admin-header").boundingBox();
    assert.ok(box && header && box.y >= Math.max(0, header.y + header.height) + 4 && box.y + box.height < 840);
    assert.equal(await page.locator("#synklogg").evaluate(el=>getComputedStyle(el).outlineWidth),"2px");
    // Hydration must respect a user who has already started typing elsewhere.
    await page.evaluate(() => {
      history.replaceState(null,"","#granskning");
      window.scrollTo(0,0);
      document.querySelector("input[name=rentMax]").focus();
      window.renderSection("granskning");
    });
    await page.locator("#granskning").waitFor();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await rent.evaluate(el=>document.activeElement===el && window.scrollY===0),true);
  }
  assert.deepEqual(errors,[]);
  console.log("K16, K18, K20, K37, K38, K74, K75, K77, K113–115 passed in isolated Chromium");
} finally {
  await browser.close();
}
