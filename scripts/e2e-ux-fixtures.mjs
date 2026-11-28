/** Disposable LOCAL fixtures for browser acceptance. Never targets a hosted DB. */
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { requireLocalDatabaseUrl } from './lib/local-db-url.mjs';

const requireExtra=createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES ?? resolve('node_modules')}/fixture-loader.cjs`);
const { Client }=requireExtra('pg');
const api=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const database=requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
assert.equal(api.protocol,'http:');assert.equal(api.hostname,'127.0.0.1');
const directory=process.env.FADDEBO_E2E_DIR ?? resolve('test-results/ux-e2e');
mkdirSync(directory,{recursive:true});
const fixturePath=`${directory}/fixtures.json`;
const db=new Client({connectionString:database.href});await db.connect();
await db.query("SET TIME ZONE 'UTC'");
const service=createClient(api.origin,process.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
async function readOnlyMaintenanceFixture(values){
 if(values.accounts.readOnlyStaff)return;
 const email=`${values.prefix}-read-only-${randomUUID().slice(0,8)}@example.invalid`,password=`Aa9!${randomUUID()}`;
 const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{first_name:'Läsande',last_name:'Testpersonal'}});
 assert.ok(!created.error&&created.data.user,'Create isolated read-only staff');
 const profile=(await db.query('SELECT id,"personId" FROM public."User" WHERE "authUserId"=$1',[created.data.user.id])).rows[0];
 assert.ok(profile,'Provision read-only staff profile');
 await db.query('UPDATE public."Person" SET "organizationId"=$1 WHERE id=$2',[values.organizationId,profile.personId]);
 await db.query('UPDATE public."User" SET "organizationId"=$1 WHERE id=$2',[values.organizationId,profile.id]);
 const role=await insert('Role',{organizationId:values.organizationId,name:'Isolerad läsande personal',slug:`${values.prefix}-maintenance-reader`});
 await insert('RolePermission',{roleId:role.id,permission:'maintenance:read'});
 await insert('UserRole',{userId:profile.id,roleId:role.id});
 values.accounts.readOnlyStaff={email,password,authId:created.data.user.id,userId:profile.id,personId:profile.personId};
 writeFileSync(fixturePath,JSON.stringify(values,null,2),{mode:0o600});
}
async function catalogFixture(values){
 if(values.catalogListingId)return;
 const existing=(await db.query('SELECT id,"unitId",slug FROM public."Listing" WHERE slug=$1',[`${values.prefix}-catalog`])).rows[0];
 const unit=existing?{id:existing.unitId}:await insert('Unit',{organizationId:values.organizationId,propertyId:values.propertyId,unitNumber:`${values.prefix}-catalog`,type:'APARTMENT',status:'PUBLISHED',address:'Testgatan 105',city:'Teststad',rent:7600,rooms:2,livingArea:56,hasBalcony:true,availableFrom:new Date(Date.now()+86400000*30)});
 const listing=existing??await insert('Listing',{organizationId:values.organizationId,unitId:unit.id,title:`${values.prefix} Publik katalogbostad`,slug:`${values.prefix}-catalog`,description:'En publicerad bostad för katalogfilter och tillgänglig bildvisning.',category:'RENTAL',status:'PUBLISHED',rent:7600});
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXpQAAAAASUVORK5CYII=','base64');
 for(const [i,kind]of ['IMAGE','IMAGE','FLOORPLAN'].entries()){
  if((await db.query('SELECT id FROM public."UnitMedia" WHERE "unitId"=$1 AND "sortOrder"=$2',[unit.id,i])).rowCount)continue;
  const id=randomUUID(),storageKey=`${values.organizationId}/${unit.id}/${id}.png`;
  const uploaded=await service.storage.from('listing-media').upload(storageKey,bytes,{contentType:'image/png'});assert.ok(!uploaded.error,'Create public catalog image');
  await insert('UnitMedia',{id,unitId:unit.id,kind,url:`/api/media/annons/${id}`,storageKey,caption:kind==='IMAGE'?(i===0?'Balkong mot gården':'Kök med matplats'):'Planritning två rum',sortOrder:i});
 }
 values.catalogUnitId=unit.id;values.catalogListingId=listing.id;values.catalogSlug=listing.slug;writeFileSync(fixturePath,JSON.stringify(values,null,2),{mode:0o600});
}
if(existsSync(fixturePath)){
 const old=JSON.parse(readFileSync(fixturePath,'utf8'));
 if((await db.query('SELECT id FROM public."Property" WHERE id=$1',[old.propertyId])).rowCount){
  await catalogFixture(old);await readOnlyMaintenanceFixture(old);console.log('Existing isolated UX fixtures reused; catalog and read-only staff fixtures available.');await db.end();process.exit(0);
 }
}

const prefix=`ux-${randomUUID().slice(0,8)}`;
const organizationId=(await db.query('SELECT id FROM public."Organization" WHERE "orgNumber"=$1',['559350-5620'])).rows[0]?.id;
assert.ok(organizationId,'Apply canonical seed before UX fixtures.');
const data={prefix,organizationId,accounts:{}};
async function insert(table,values){
 const names=Object.keys(values);
 const result=await db.query(`INSERT INTO public."${table}" (${names.map(n=>`"${n}"`).join(',')}) VALUES (${names.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,Object.values(values));
 return result.rows[0];
}
async function account(key,firstName,role){
 const email=`${prefix}-${key}@example.invalid`,password=`Aa9!${randomUUID()}`;
 const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{first_name:firstName,last_name:'Test'}});
 assert.ok(!created.error&&created.data.user,`Create ${key}: ${created.error?.message??'no user'}`);
 const row=(await db.query('SELECT id,"personId" FROM public."User" WHERE "authUserId"=$1',[created.data.user.id])).rows[0];
 assert.ok(row,`Provisioned ${key} application profile`);
 // Fixture membership is explicit: other test organizations may predate the seed.
 await db.query('UPDATE public."Person" SET "organizationId"=$1 WHERE id=$2',[organizationId,row.personId]);
 await db.query('UPDATE public."User" SET "organizationId"=$1 WHERE id=$2',[organizationId,row.id]);
 await db.query('UPDATE public."Notification" SET "organizationId"=$1 WHERE "personId"=$2',[organizationId,row.personId]);
 if(role){
  await db.query('INSERT INTO public."UserRole" ("userId","roleId") SELECT $1,id FROM public."Role" WHERE slug=$2 AND "organizationId" IS NULL',[row.id,role]);
 }
 data.accounts[key]={email,password,authId:created.data.user.id,userId:row.id,personId:row.personId};
 return data.accounts[key];
}
await account('owner','Ägare','superadmin');
await account('manager','Förvaltare','property-manager');
await account('scoped','Avgränsad');
await account('tenant','Boende','tenant');
await account('applicant','Sökande');
await account('contractor','Entreprenör','contractor');
await account('otherTenant','Annan');
const primaryBrand=(await db.query('SELECT id FROM public."Brand" WHERE "organizationId"=$1 AND "isPrimary"',[organizationId])).rows[0].id;
const otherOrg=await insert('Organization',{name:`${prefix} Annat bolag`,legalName:'Isolerat testbolag AB'});
data.otherOrganizationId=otherOrg.id;
await insert('Brand',{organizationId:otherOrg.id,name:'Test',slug:prefix,legalDisplayName:'Isolerat testbolag AB',isPrimary:true});
await db.query('UPDATE public."Person" SET "organizationId"=$1 WHERE id=$2',[otherOrg.id,data.accounts.otherTenant.personId]);
await db.query('UPDATE public."User" SET "organizationId"=$1 WHERE id=$2',[otherOrg.id,data.accounts.otherTenant.userId]);
const property=await insert('Property',{organizationId,name:`${prefix} Björken`,address:'Testgatan 1',city:'Teststad',publiclyListed:true});
const second=await insert('Property',{organizationId,name:`${prefix} Eken`,address:'Testgatan 2',city:'Teststad'});
const foreign=await insert('Property',{organizationId:otherOrg.id,name:`${prefix} Hemlig fastighet`,address:'Testgatan 9',city:'Teststad'});
data.propertyId=property.id;data.otherPropertyId=second.id;data.foreignPropertyId=foreign.id;
await db.query('INSERT INTO public."UserRole" ("userId","roleId","propertyId") SELECT $1,id,$2 FROM public."Role" WHERE slug=$3 AND "organizationId" IS NULL',[data.accounts.scoped.userId,property.id,'property-owner']);
async function unit(name,propertyId,org=organizationId,status='NOT_PUBLISHED'){
 return insert('Unit',{organizationId:org,propertyId,unitNumber:`${prefix}-${name}`,type:'APARTMENT',status,address:`Testgatan ${name}`,city:'Teststad',rent:7500,rooms:2,livingArea:55,availableFrom:new Date(Date.now()+86400000*30)});
}
const rented=await unit('101',property.id,organizationId,'RENTED');
const draft=await unit('102',property.id);
const published=await unit('103',property.id,organizationId,'PUBLISHED');
const excluded=await unit('201',second.id);
const foreignUnit=await unit('901',foreign.id,otherOrg.id,'RENTED');
Object.assign(data,{tenantUnitId:rented.id,listingUnitId:draft.id,publishedUnitId:published.id,excludedUnitId:excluded.id,foreignUnitId:foreignUnit.id});
async function listing(key,u,status='DRAFT'){
 const item=await insert('Listing',{organizationId:u.organizationId,unitId:u.id,title:`${prefix} ${key}`,slug:`${prefix}-${key.toLowerCase()}`,description:'En ljus testbostad med två rum, kök och goda kommunikationer.',category:'RENTAL',status,rent:7500});data[`${key}ListingId`]=item.id;return item;
}
const listingDraft=await listing('draft',draft);
const listingPublished=await listing('published',published,'PUBLISHED');
const listingExcluded=await listing('excluded',excluded);
const listingForeign=await listing('foreign',foreignUnit);
async function application(listingRecord,personId,key){
 const row=await insert('Application',{organizationId:listingRecord.organizationId,listingId:listingRecord.id,status:'UNDER_REVIEW',submittedAt:new Date(),consentGivenAt:new Date()});
 await insert('ApplicationMember',{applicationId:row.id,personId,role:'MAIN_APPLICANT'});
 data[`${key}ApplicationId`]=row.id;return row;
}
await application(listingPublished,data.accounts.applicant.personId,'main');
await application(listingExcluded,data.accounts.applicant.personId,'excluded');
await application(listingForeign,data.accounts.otherTenant.personId,'foreign');
const active=await insert('Contract',{organizationId,unitId:rented.id,contractNumber:`${prefix}-A1`,status:'ACTIVE',startDate:new Date(Date.now()-86400000*40),rent:7500});
await insert('ContractParty',{contractId:active.id,personId:data.accounts.tenant.personId,role:'TENANT'});
await db.query('INSERT INTO public."PersonRole" ("personId",role) VALUES ($1,$2) ON CONFLICT DO NOTHING',[data.accounts.tenant.personId,'TENANT']);
data.contractId=active.id;
const foreignContract=await insert('Contract',{organizationId:otherOrg.id,unitId:foreignUnit.id,contractNumber:`prefix-F1`,status:'ACTIVE',startDate:new Date(Date.now()-86400000*40),rent:7500});
await insert('ContractParty',{contractId:foreignContract.id,personId:data.accounts.otherTenant.personId,role:'TENANT'});
data.foreignContractId=foreignContract.id;
const signingUnit=await unit('104',property.id);
const signing=await insert('Contract',{organizationId,unitId:signingUnit.id,contractNumber:`${prefix}-SIGN`,status:'APPROVED',startDate:new Date(Date.now()+86400000*40),rent:7500});
await insert('ContractParty',{contractId:signing.id,personId:data.accounts.applicant.personId,role:'TENANT'});
data.signingContractId=signing.id;
const invoice=await insert('Invoice',{organizationId,personId:data.accounts.tenant.personId,contractId:active.id,unitId:rented.id,invoiceNumber:`${prefix}-1001`,status:'SENT',invoiceDate:new Date(),dueDate:new Date(Date.now()+86400000*10),totalAmount:7500,ocr:'1234567890',bankgiro:'123-4567'});
await insert('InvoiceLine',{invoiceId:invoice.id,description:'Hyra för testbostad',quantity:1,unitPrice:7500,amount:7500,vatRate:0});
data.invoiceId=invoice.id;
const foreignInvoice=await insert('Invoice',{organizationId:otherOrg.id,personId:data.accounts.otherTenant.personId,contractId:foreignContract.id,unitId:foreignUnit.id,invoiceNumber:`${prefix}-9001`,status:'SENT',invoiceDate:new Date(),dueDate:new Date(Date.now()+86400000*10),totalAmount:7500});
data.foreignInvoiceId=foreignInvoice.id;
const nextRequestNumber=Number((await db.query('SELECT COALESCE(MAX("requestNumber"),800000)+1 AS n FROM public."MaintenanceRequest" WHERE "organizationId"=$1',[organizationId])).rows[0].n);
const request=await insert('MaintenanceRequest',{organizationId,propertyId:property.id,unitId:rented.id,personId:data.accounts.tenant.personId,requestNumber:nextRequestNumber,title:`${prefix} Droppande kran`,description:'Kranen i köket droppar efter stängning.',category:'Vatten och avlopp',status:'RECEIVED',priority:'NORMAL',contactPhone:'0100000',masterKeyAllowed:false});
data.requestId=request.id;
await insert('MaintenanceComment',{requestId:request.id,authorUserId:data.accounts.owner.userId,authorName:'Förvaltningen',body:'Intern kontroll som boende inte får se.',isInternal:true});
await insert('MaintenanceComment',{requestId:request.id,authorUserId:data.accounts.owner.userId,authorName:'Förvaltningen',body:'Vi återkommer med en tid.',isInternal:false});
const supplier=await insert('Supplier',{organizationId,name:`${prefix} Rörservice`,email:`${prefix}-supplier@example.invalid`,phone:'0100000',specialty:'VVS'});
const otherSupplier=await insert('Supplier',{organizationId,name:`${prefix} Annan entreprenör`});
data.supplierId=supplier.id;data.otherSupplierId=otherSupplier.id;
await db.query('UPDATE public."User" SET "supplierId"=$1 WHERE id=$2',[supplier.id,data.accounts.contractor.userId]);
const nextOrderNumber=Number((await db.query('SELECT COALESCE(MAX("orderNumber"),800000)+1 AS n FROM public."WorkOrder" WHERE "organizationId"=$1',[organizationId])).rows[0].n);
const workOrder=await insert('WorkOrder',{organizationId,requestId:request.id,supplierId:supplier.id,assigneeUserId:data.accounts.manager.userId,orderNumber:nextOrderNumber,status:'OFFERED',priority:'NORMAL',title:`${prefix} Laga kran`,description:'Kontrollera och byt packning.',scheduledAt:new Date(Date.now()+86400000)});
const excludedOrder=await insert('WorkOrder',{organizationId,requestId:request.id,supplierId:otherSupplier.id,orderNumber:nextOrderNumber+1,status:'OFFERED',priority:'NORMAL',title:`${prefix} Annans arbetsorder`,description:'Ska inte visas för den första entreprenören.'});
data.workOrderId=workOrder.id;data.excludedWorkOrderId=excludedOrder.id;
const message=await insert('Message',{organizationId,senderPersonId:data.accounts.owner.personId,recipientPersonId:data.accounts.tenant.personId,subject:`${prefix} Välkommen hem`,body:'Här finns viktig information om din bostad.'});
const secondMessage=await insert('Message',{organizationId,senderPersonId:data.accounts.owner.personId,recipientPersonId:data.accounts.tenant.personId,subject:`${prefix} Nästa meddelande`,body:'Detta ska förbli oläst tills det öppnas.'});
data.messageId=message.id;data.secondMessageId=secondMessage.id;
const notification=await insert('Notification',{organizationId,personId:data.accounts.tenant.personId,eventType:'maintenance.received',title:`${prefix} Information`,body:'Din felanmälan är mottagen.'});data.notificationId=notification.id;
const protectedPerson=await insert('Person',{organizationId,firstName:'Skyddat fixture',lastName:'Får ej läcka',protectedIdentity:true});data.protectedPersonId=protectedPerson.id;
const pdf=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 60>>stream\nBT /F1 16 Tf 20 100 Td (FaddeBo local UX fixture) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXpQAAAAASUVORK5CYII=','base64');
writeFileSync(`${directory}/fixture.pdf`,pdf);writeFileSync(`${directory}/fixture.png`,png);
const documentKey=`${organizationId}/${data.accounts.tenant.personId}/${randomUUID()}.pdf`;
const upload=await service.storage.from('tenant-documents').upload(documentKey,pdf,{contentType:'application/pdf'});
assert.ok(!upload.error,`Upload tenant fixture: ${upload.error?.message}`);
for(let i=0;i<56;i++){
 const row=await insert('Document',{organizationId,type:i===55?'FLOORPLAN':'OTHER',title:`${prefix} ${i===55?'Planritning':'Boendeguide'} ${String(i+1).padStart(2,'0')}`,fileName:'fixture.pdf',mimeType:'application/pdf',sizeBytes:pdf.length,storageKey:documentKey,storageBucket:'tenant-documents',sha256:createHash('sha256').update(pdf).digest('hex'),personId:data.accounts.tenant.personId});
 if(i===0)data.documentId=row.id;
}
writeFileSync(fixturePath,JSON.stringify(data,null,2),{mode:0o600});
await catalogFixture(data);
await readOnlyMaintenanceFixture(data);
await db.query("NOTIFY pgrst, 'reload schema'");await db.end();
console.log('Created local UX fixtures: eight account capacities, two organizations, property-scoped records, rental/signing, maintenance, work orders, messages and private documents.');
