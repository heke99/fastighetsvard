import {z} from "zod";
export const id=z.string().trim().min(1).max(200);
const short=z.string().max(500).optional();
export const date=z.string().max(40).refine(v=>/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v.slice(0,10)+"T00:00:00Z").toISOString().slice(0,10)===v.slice(0,10),"Ogiltigt datum");
export const sourceTimestamp = date.refine(value => /(?:Z|[+-]\d{2}:\d{2})$/.test(value), "Källtiden måste innehålla tidszon");
export const amount=z.number().finite().min(-1e12).max(1e12);
export const currency=z.string().regex(/^[A-Za-z]{3}$/).transform(v=>v.toUpperCase());
const invoice=z.object({externalId:id,invoiceNumber:id,externalCustomerId:id,externalContractId:id.optional(),invoiceDate:date,dueDate:date,periodStart:date.optional(),periodEnd:date.optional(),totalAmount:amount,vatAmount:amount.optional(),paidAmount:amount.optional(),currency:currency.optional(),status:z.enum(["draft","sent","partially_paid","paid","overdue","reminded","collection","credited","cancelled"]),ocr:short,bankgiro:short,reference:short,lines:z.array(z.object({description:z.string().max(2000),quantity:amount,unitPrice:amount,vatRate:amount,amount})).max(1000).optional(),isCreditNote:z.boolean().optional(),creditsExternalInvoiceId:id.optional(),sourceUpdatedAt:sourceTimestamp.optional(),sourceVersion:short});
const payment=z.object({externalId:id,externalInvoiceId:id,amount,currency,paidAt:date,sourceUpdatedAt:sourceTimestamp.optional(),method:short,reference:short});
const customer=z.object({externalId:id,phone:z.string().max(30).optional(),address:short});
const contract=z.object({externalContractId:id,contractNumber:id});
export function parseAccountingEvent(envelope:unknown){
  const root=z.object({type:z.string(),data:z.record(z.string(),z.unknown())}).safeParse(envelope);
  if(!root.success)return null;
  const {type,data}=root.data;
  if(["invoice.created","invoice.updated","invoice.sent","invoice.paid","invoice.partially_paid","invoice.overdue","invoice.credited","credit_note.created"].includes(type)){
    const parsed=invoice.safeParse(type==="credit_note.created"?{...data,isCreditNote:true}:data);
    return parsed.success?{kind:"invoice" as const,data:parsed.data}:null;
  }
  if(["payment.created","payment.updated"].includes(type)){const p=payment.safeParse(data);return p.success?{kind:"payment" as const,data:p.data}:null;}
  if(["customer.created","customer.updated"].includes(type)){const p=customer.safeParse(data);return p.success?{kind:"customer" as const,data:p.data}:null;}
  if(type==="contract_reference.updated"){const p=contract.safeParse(data);return p.success?{kind:"contract" as const,data:p.data}:null;}
  return null;
}
