import { z } from "zod";
import { id, date, amount, currency, sourceTimestamp } from "@/lib/integrations/accounting-event";

const lineSchema = z.object({
  description: z.string().trim().min(1).max(2000),
  quantity: amount,
  unit_price: amount,
  vat_rate: amount,
  amount: amount,
});

const invoiceSchema = z.object({
  external_system: id,
  external_id: id,
  invoice_number: id,
  external_customer_id: id,
  external_contract_id: id.optional(),
  invoice_date: date,
  due_date: date,
  period_start: date.optional(),
  period_end: date.optional(),
  total_amount: amount,
  vat_amount: amount.optional(),
  paid_amount: amount.optional(),
  currency: currency.optional(),
  status: z.enum([
    "draft", "sent", "partially_paid", "paid", "overdue",
    "reminded", "collection", "credited", "cancelled",
  ]),
  ocr: z.string().max(500).optional(),
  bankgiro: z.string().max(500).optional(),
  reference: z.string().max(500).optional(),
  is_credit_note: z.boolean().default(false),
  credits_external_invoice_id: id.optional(),
  source_version: z.string().max(500).optional(),
  source_updated_at: sourceTimestamp.optional(),
  lines: z.array(lineSchema).max(1000).optional(),
});

export const invoiceSyncSchema = z.object({ invoices: z.array(invoiceSchema).min(1).max(500) });

const paymentSchema = z.object({
  external_system: id,
  external_id: id,
  external_invoice_id: id,
  amount,
  currency: currency.default("SEK"),
  paid_at: date,
  source_updated_at: sourceTimestamp.optional(),
  method: z.string().max(500).optional(),
  reference: z.string().max(500).optional(),
});

export const paymentSyncSchema = z.object({ payments: z.array(paymentSchema).min(1).max(500) });

