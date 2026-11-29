/** Real-browser WCAG, responsive structure and keyboard audit of role routes. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
const requireExtra=createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES??resolve('node_modules')}/audit-loader.cjs`);
const {chromium}=requireExtra('playwright-core');
const directory=process.env.FADDEBO_E2E_DIR??resolve('test-results/uiux-final'),phase=process.env.FADDEBO_UIUX_AUDIT_PHASE??'final';
const base=new URL(process.env.E2E_BASE_URL);assert.ok(base.protocol==='http:'&&base.hostname==='127.0.0.1');
const fixtures=JSON.parse(readFileSync(`${directory}/fixtures.json`,'utf8')),axe=readFileSync(process.env.FADDEBO_AXE_SOURCE,'utf8');
const buildId=readFileSync('.next/BUILD_ID','utf8').trim(),results=[],pageErrors=[];
const evidence=`${directory}/uiux-final-evidence`;mkdirSync(evidence,{recursive:true});
const routes={
 public:['/','/lediga-bostader','/lediga-objekt','/lokaler','/parkering','/till-salu','/vara-fastigheter',`/vara-fastigheter/${fixtures.propertyId}`,`/annons/${fixtures.catalogSlug}`,'/kontakt','/felanmalan','/vanliga-fragor','/integritetspolicy','/tillganglighet','/logga-in','/skapa-konto','/glomt-losenord','/aterstall-losenord'],
 owner:['/admin','/admin/sok','/admin/fastigheter',`/admin/fastigheter/${fixtures.propertyId}`,'/admin/fastigheter?vy=ny','/admin/objekt',`/admin/objekt?objekt=${fixtures.tenantUnitId}`,'/admin/objekt?vy=ny','/admin/annonser',`/admin/annonser/${fixtures.draftListingId}`,'/admin/felanmalan',`/admin/felanmalan?arende=${fixtures.requestId}`,'/admin/arbetsorder',`/admin/arbetsorder?order=${fixtures.workOrderId}`,'/admin/hyresgaster',`/admin/hyresgaster/${fixtures.accounts.tenant.personId}`,'/admin/hyresgaster/ny','/admin/hyresgaster/import','/admin/hyresgaster/gallring','/admin/ansokningar',`/admin/ansokningar/${fixtures.mainApplicationId}`,'/admin/avtal',`/admin/avtal?avtal=${fixtures.contractId}`,`/admin/avtal/${fixtures.signingContractId}/signering`,'/admin/fakturor',`/admin/fakturor?faktura=${fixtures.invoiceId}`,'/admin/uppsagningar','/admin/entreprenorer','/admin/rapporter','/admin/revisionslogg','/admin/installningar','/admin/anvandare','/admin/integrationer','/admin/api-nycklar','/admin/webhooks',...(phase==='baseline'?[]:['/admin/meddelanden','/admin/meddelanden?vy=ny','/admin/visningar'])],
 tenant:['/mina-sidor','/mina-sidor/boende','/mina-sidor/felanmalan',`/mina-sidor/felanmalan/${fixtures.requestId}`,'/mina-sidor/felanmalan/ny','/mina-sidor/avtal',`/mina-sidor/avtal/${fixtures.contractId}`,'/mina-sidor/fakturor',`/mina-sidor/fakturor/${fixtures.invoiceId}`,'/mina-sidor/dokument','/mina-sidor/meddelanden',`/mina-sidor/meddelanden/${fixtures.messageId}`,'/mina-sidor/profil','/mina-sidor/bevakningar','/mina-sidor/favoriter','/mina-sidor/ansokningar','/mina-sidor/visningar'],
 applicant:['/mina-sidor','/mina-sidor/ansokningar',`/mina-sidor/ansokningar/${fixtures.mainApplicationId}`,'/mina-sidor/visningar','/mina-sidor/meddelanden','/mina-sidor/dokument'],
 contractor:['/entreprenor',`/entreprenor?order=${fixtures.workOrderId}`,...(phase==='baseline'?[]:['/entreprenor/kalender'])],
 };
const smoke=process.argv.includes('--smoke');
const selectedPaths=new Set(process.argv.filter(value=>value.startsWith('--path=')).map(value=>value.slice(7)));
const smokePaths=new Set(['/','/lediga-bostader',`/annons/${fixtures.catalogSlug}`,'/logga-in','/skapa-konto','/admin','/admin/objekt','/admin/hyresgaster','/admin/rapporter','/admin/revisionslogg','/admin/integrationer','/mina-sidor','/mina-sidor/profil','/mina-sidor/felanmalan/ny','/mina-sidor/dokument','/entreprenor']);
const browser=await chromium.launch({...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const save=()=>writeFileSync(`${directory}/uiux-audit-${phase}.json`,JSON.stringify({at:new Date().toISOString(),phase,buildId,axeVersion:'4.10.3',widths:[320,375,390,768,900,1024,1440],results,pageErrors},null,2));
try{
 for(const [role,paths]of Object.entries(routes)){
  if(selectedPaths.size&&!paths.some(path=>selectedPaths.has(path)))continue;
  const context=await browser.newContext({baseURL:base.origin,viewport:{width:1440,height:1000},locale:'sv-SE',timezoneId:'Europe/Stockholm'}),page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',error=>pageErrors.push({role,message:error.message.slice(0,500)}));
  if(role!=='public'){
   await page.goto('/logga-in',{waitUntil:'networkidle'});const form=page.locator('form').filter({has:page.getByLabel('Lösenord',{exact:true})});
   await form.getByLabel('E-postadress',{exact:true}).fill(fixtures.accounts[role].email);await form.getByLabel('Lösenord',{exact:true}).fill(fixtures.accounts[role].password);await form.getByRole('button',{name:'Logga in',exact:true}).click();await page.waitForURL(url=>!url.pathname.startsWith('/logga-in'));await page.waitForLoadState('networkidle');
  }
  for(const path of paths){
   if(selectedPaths.size&&!selectedPaths.has(path))continue;
   if(smoke&&!smokePaths.has(path))continue;
   const entry={role,path,result:'FAIL',views:[],accessibility:[]};results.push(entry);
   try{
    const response=await page.goto(path,{waitUntil:'networkidle',timeout:45000});entry.status=response?.status();assert.equal(entry.status,200);
    await page.locator('main h1').first().waitFor();entry.title=(await page.locator('main h1').first().innerText()).slice(0,100);
    assert.ok(!/Application error:|Internal Server Error|Ett fel uppstod vid hämtning|Sidan kunde inte hämtas|Sidan kunde inte hittas/.test(await page.locator('main').innerText()),`${path}: error UI must not count as an accepted route`);
    for(const width of [1440,1024,900,768,390,375,320]){
     await page.setViewportSize({width,height:950});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     const view=await page.evaluate(()=>{
      const visible=element=>{const r=element.getBoundingClientRect(),s=getComputedStyle(element);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&!element.closest('[inert]')&&!(s.clip==='rect(0px, 0px, 0px, 0px)'&&document.activeElement!==element);};
      const label=element=>element.getAttribute('aria-label')||Array.from(element.labels??[]).map(label=>label.textContent).join(' ')||element.textContent||element.getAttribute('title')||'';
      const controls=Array.from(document.querySelectorAll('a,button,summary,select,input:not([type="hidden"]),textarea')).filter(visible);
      const inlineException=element=>{
       if(element.tagName!=='A')return null;
       const href=element.getAttribute('href'),path=location.pathname,parent=element.parentElement,text=parent?.textContent?.trim()??'',own=element.textContent?.trim()??'';
       if(text===own)return null; // Standalone links inside a paragraph still need 44px.
       if(parent?.tagName==='P'&&['/felanmalan','/integritetspolicy','/tillganglighet'].includes(path)&&href?.startsWith('mailto:'))return 'Inline email link within explanatory prose';
       if(path==='/skapa-konto'&&href==='/integritetspolicy'&&parent?.tagName==='SPAN'&&element.closest('label'))return 'Inline privacy-policy link within the full consent sentence';
       if(/^\/mina-sidor\/meddelanden\/[^/]+$/.test(path)&&parent?.tagName==='P'&&['/mina-sidor/felanmalan','/kontakt'].includes(href))return 'Inline help link within explanatory inbox prose';
       return null;
      };
      const targetObservations=controls.flatMap(element=>{let rect=element.getBoundingClientRect();if(['checkbox','radio'].includes(element.getAttribute('type'))){const associated=[...(element.labels??[])].filter(visible);if(associated.length)rect=associated[0].getBoundingClientRect();}return rect.width<43.5||rect.height<43.5?[{tag:element.tagName,label:label(element).trim().slice(0,90),width:Math.round(rect.width*10)/10,height:Math.round(rect.height*10)/10,classes:typeof element.className==='string'?element.className:'',parentTag:element.parentElement?.tagName,context:element.parentElement?.textContent?.trim().slice(0,180),href:element.getAttribute('href'),exception:inlineException(element)}]:[];});
      const smallTargets=targetObservations.filter(target=>!target.exception),inlineTargetExceptions=targetObservations.filter(target=>target.exception);
      const ids=Array.from(document.querySelectorAll('[id]')).map(node=>node.id),duplicates=[...new Set(ids.filter((id,index)=>ids.indexOf(id)!==index))];
      const brokenImages=Array.from(document.images).filter(image=>visible(image)&&image.complete&&image.currentSrc&&!image.naturalWidth).map(image=>({alt:image.alt,path:new URL(image.currentSrc).pathname}));
      const overflowingElements=Array.from(document.querySelectorAll('main *')).filter(visible).flatMap(element=>{const r=element.getBoundingClientRect();return r.right>innerWidth+2?[{tag:element.tagName,id:element.id,classes:typeof element.className==='string'?element.className:'',text:(element.textContent??'').trim().slice(0,80),left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width)}]:[];}).sort((a,b)=>b.right-a.right).slice(0,15);
      return{width:innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:document.documentElement.scrollWidth>innerWidth+2,overflowingElements,smallTargets,inlineTargetExceptions,duplicateIds:duplicates,brokenImages};
     });entry.views.push(view);
     if(width===1440||width===320){await page.evaluate(axe);const audit=await page.evaluate(async()=>{const result=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return{violations:result.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,help:v.help,nodes:v.nodes.map(node=>({target:node.target,summary:node.failureSummary})).slice(0,12)})),incomplete:result.incomplete.map(v=>({id:v.id,nodes:v.nodes.length,details:v.nodes.map(node=>({target:node.target,summary:node.failureSummary,html:node.html})).slice(0,16)}))};});entry.accessibility.push({width,...audit});}
    }
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
    const focus=[];
    for(let index=0;index<10;index++){await page.keyboard.press('Tab');focus.push(await page.evaluate(()=>{const el=document.activeElement,r=el?.getBoundingClientRect(),s=el?getComputedStyle(el):null;return{tag:el?.tagName,label:(el?.getAttribute('aria-label')||el?.textContent||'').trim().slice(0,60),visible:Boolean(r&&r.width&&r.height),outline:s?.outlineStyle,outlineWidth:s?.outlineWidth,shadow:s?.boxShadow};}));}
    entry.keyboard={tabStops:focus,hiddenFocus:focus.some(f=>!f.visible)};
    // Text-resize check is recorded separately from native browser zoom.
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    entry.textResize200=await page.evaluate(()=>({method:'200% root-font text resize',overflow:document.documentElement.scrollWidth>innerWidth+2,scrollWidth:document.documentElement.scrollWidth,width:innerWidth}));
    await page.evaluate(()=>document.documentElement.style.fontSize='');
    entry.result=entry.views.some(v=>v.overflow||v.duplicateIds.length||v.brokenImages.length||v.smallTargets.length)||entry.accessibility.some(a=>a.violations.length)||entry.keyboard.hiddenFocus||entry.textResize200.overflow?'FAIL':'PASS';
    if(entry.result==='FAIL'||['/','/admin','/mina-sidor','/entreprenor','/admin/rapporter'].includes(path)){
     await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${evidence}/audit-${phase}-${role}-${path.replace(/[^a-z0-9]+/gi,'-').slice(0,90)||'home'}.png`,fullPage:true});
    }
    console.log(`${entry.result} ${role} ${path} axe=${entry.accessibility.reduce((n,a)=>n+a.violations.length,0)} overflow=${entry.views.filter(v=>v.overflow).length}`);
   }catch(error){entry.error=error.message.slice(0,1200);console.log(`FAIL ${role} ${path}: ${entry.error.slice(0,250)}`);}
   save();
  }
  await context.close();
 }
}finally{save();await browser.close();}
if(results.some(result=>result.result==='FAIL')||pageErrors.length)process.exitCode=1;
