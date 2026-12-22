import {chromium} from 'playwright'
import assert from 'node:assert/strict'
export async function verifyRoles({createAccount,app,browser}){
 assert.equal(new URL(app).hostname,'127.0.0.1')

 try{
 for(const owner of [false,true]){
 const user=await createAccount(owner?'RoleOwner':'RoleApplicant',owner)
 const context=await browser.newContext()
 await context.addCookies([...user.cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:app})))
 const page=await context.newPage()
 page.setDefaultTimeout(18000)
 const open=async path=>{const r=await page.goto(app+path,{waitUntil:'networkidle'});assert.equal(r.status(),200);assert.equal(new URL(page.url()).pathname,path.split('?')[0]);await page.locator('h1').first().waitFor()}
 const widths=async()=>{for(const width of [320,375,768,1280]){await page.setViewportSize({width,height:820});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout '+width+' '+page.url())}}
 if(!owner){
 await open('/mina-sidor')
 await widths()
 await page.setViewportSize({width:375,height:800})
 const toggle=page.locator('button[aria-controls="mina-sidor-navigation"]')
 await toggle.focus();await page.keyboard.press('Enter');await page.locator('#mina-sidor-navigation:visible').waitFor()
 await page.keyboard.press('Escape');await page.locator('#mina-sidor-navigation:visible').waitFor({state:'hidden'})
 assert.equal(await toggle.evaluate(el=>el===document.activeElement),true)
 await page.goto(app+'/admin/hyresgaster/import/kontakter',{waitUntil:'networkidle'})
 assert.equal(new URL(page.url()).pathname,'/mina-sidor')
 console.log('K20 K38 portal, keyboard, applicant denied import')
 }else{
 await open('/admin/hyresgaster/import/kontakter')
 assert.equal(await page.locator('nav[aria-label="Sidans plats"] [aria-current=page]').innerText(),'Kontaktimport')
 await widths()
 await page.getByRole('button',{name:'Fäll ihop adminmenyn'}).click()
 await page.getByRole('button',{name:'Visa hela adminmenyn'}).click()
 console.log('K16 K92 K128 admin menu and contact breadcrumb')
 await open('/admin/hyresgaster?q=RoleApplicant')
 await page.getByText('RoleApplicant CITest',{exact:false}).first().waitFor()
 await widths();console.log('K19 K64 people, row and layout')
 const link=page.getByRole('link',{name:'RoleApplicant CITest',exact:true}).first()
 const personId=new URL(await link.getAttribute('href'),app).pathname.split('/').pop()
 await link.click()
 await page.getByRole('link',{name:'Till hyresgäster och personer',exact:true}).click()
 await page.waitForURL(u=>u.searchParams.get('q')==='RoleApplicant' && u.hash==='#person-'+personId)
 await page.locator('[id="person-'+personId+'"]').waitFor()
 console.log('K63 search and row restored')
 for(const path of ['/admin/intresseanmalningar','/admin/installningar','/admin/ansokningar','/admin/felanmalan']){await open(path);console.log(path,'ok')}
 }
 await context.close()
 }
 }finally{}
}
