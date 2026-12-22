import assert from 'node:assert/strict'
export async function verify({tab,check,app,org}){
 const go=async(role,path)=>{
  const p=await tab(role)
  assert.equal((await p.goto(app+path,{waitUntil:'networkidle'})).status(),200)
  assert.equal(new URL(p.url()).pathname,path.split('?')[0])
  return p
 }
 const box='/mina-sidor/meddelanden'
 await check('K58',async()=>{
  const p=await go('tenant',box+'?typ=meddelanden&olasta=1')
  await p.getByText('QA58 rubrik',{exact:true}).click()
  await p.getByText('Läst',{exact:true}).first().waitFor()
  await p.getByText('Till inkorgen',{exact:true}).click()
  await p.getByText('Inga olästa meddelanden i det här urvalet.',{exact:true}).waitFor()
  assert.equal(await p.getByText('Inga meddelanden på den här sidan.').count(),0)
  await p.getByText('Visa även lästa').click()
  await p.getByText('QA58 rubrik',{exact:true}).waitFor()
  await p.reload({waitUntil:'networkidle'})
  await p.getByText('Meddelanden (0 olästa)',{exact:true}).waitFor()
 })
 await check('K59',async()=>{
  const p=await go('applicant','/mina-sidor')
  const link=p.locator('a[href="/mina-sidor/meddelanden"]:visible').filter({hasText:'Meddelanden'}).first()
  await link.click()
  await p.locator('a[aria-current="page"]').filter({hasText:'Notiser (1 olästa)'}).waitFor()
  await p.getByText('QA59 rubrik',{exact:true}).click()
  await p.getByText('Läst',{exact:true}).first().waitFor()
  await p.getByText('Till inkorgen',{exact:true}).click()
  await p.getByText('Notiser (0 olästa)',{exact:true}).waitFor()
  await p.getByText('QA59 rubrik',{exact:true}).waitFor()
 })
 await check('K75',async()=>{
  const p=await go('applicant','/lediga-bostader?city=Vadstena&rentMax=8000&elevator=1')
  const rent=p.locator('#rentMax')
  await p.getByText('Spara sökning',{exact:true}).click()
  await p.getByText('Sökningen är sparad',{exact:true}).waitFor()
  await rent.fill('6800')
  await p.getByText('Tillämpa ändringar',{exact:true}).waitFor()
  assert.equal(await p.getByText('Sökningen är sparad',{exact:true}).count(),0)
  await p.goto(app+'/mina-sidor/bevakningar',{waitUntil:'networkidle'})
  await p.getByText('Visa träffar',{exact:true}).click()
  await p.waitForURL(u=>u.searchParams.get('rentMax')==='8000')
  assert.equal(await rent.inputValue(),'8000')
 })
 await check('K102',async()=>{
  const path='/mina-sidor/felanmalan'
  const p=await go('tenant',path)
  await p.getByRole('link',{name:'Sida 2',exact:true}).click()
  const item=p.locator('a[href="'+path+'/'+org+'-hist-50?sida=2"]')
  await item.click()
  await p.getByRole('link',{name:/Mina felanmälningar/}).filter({hasText:'←'}).click()
  await item.waitFor()
  assert.equal(new URL(p.url()).searchParams.get('sida'),'2')
 })
}
