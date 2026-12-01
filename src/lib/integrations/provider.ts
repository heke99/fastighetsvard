/**
 * Providerbaserat integrationslager mot bokföringssystem.
 *
 * Varje leverantör (Fortnox, Visma, Björn Lundén, Business Central, ...)
 * implementerar samma interface. Plattformen skapar aldrig kopior av externa
 * poster – allt mappas via ExternalReference med unika externa ID:n.
 */

export interface ExternalCustomer {
  externalId: string;
  customerNumber?: string;
  name: string;
  email?: string;
  phone?: string;
  personalNumber?: string;
  orgNumber?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  sourceUpdatedAt?: string;
  sourceVersion?: string;
}

export interface ExternalInvoiceLine {
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  amount: number;
}

export interface ExternalInvoice {
  externalId: string;
  invoiceNumber: string;
  externalCustomerId: string;
  externalContractId?: string;
  invoiceDate: string;
  dueDate: string;
  periodStart?: string;
  periodEnd?: string;
  totalAmount: number;
  vatAmount?: number;
  paidAmount?: number;
  currency?: string;
  status: "draft" | "sent" | "partially_paid" | "paid" | "overdue" | "reminded" | "collection" | "credited" | "cancelled";
  ocr?: string;
  bankgiro?: string;
  reference?: string;
  lines?: ExternalInvoiceLine[];
  isCreditNote?: boolean;
  creditsExternalInvoiceId?: string;
  sourceUpdatedAt?: string;
  sourceVersion?: string;
}

export interface ExternalPayment {
  externalId: string;
  externalInvoiceId: string;
  amount: number;
  currency: string;
  paidAt: string;
  sourceUpdatedAt?: string;
  method?: string;
  reference?: string;
}

export interface AccountingProvider {
  readonly name: string;
  fetchCustomers(since?: Date): Promise<ExternalCustomer[]>;
  fetchInvoices(since?: Date): Promise<ExternalInvoice[]>;
  fetchPayments(since?: Date): Promise<ExternalPayment[]>;
  /** Cursor must stay stable for the source snapshot; limit is at most 100. */
  fetchSyncPage?(domain: "customers" | "invoices" | "payments", cursor: string | null, limit: number): Promise<{
    items: (ExternalCustomer | ExternalInvoice | ExternalPayment)[]; nextCursor: string | null;
  }>;
  fetchInvoicePdf(externalInvoiceId: string): Promise<Buffer | null>;
  pushCustomerUpdate(customer: ExternalCustomer): Promise<void>;
  pushContractReference(externalCustomerId: string, contractNumber: string): Promise<void>;
}

export type ProviderCredentials = Record<string, string>;

export type ProviderFactory = (credentials: ProviderCredentials, settings?: Record<string, unknown>) => AccountingProvider;

type ProviderRegistration = { factory: ProviderFactory; invoicePdf: boolean };
const registry = new Map<string, ProviderRegistration>();

export function registerProvider(name: string, factory: ProviderFactory, options?: { invoicePdf: boolean }) {
  registry.set(name, { factory, invoicePdf: options?.invoicePdf === true });
}

export function createProvider(
  name: string,
  credentials: ProviderCredentials,
  settings?: Record<string, unknown>
): AccountingProvider {
  const registered = registry.get(name);
  if (!registered) {
    throw new Error(
      `Okänd bokföringsprovider: ${name}. Registrerade: ${[...registry.keys()].join(", ") || "(inga)"}`
    );
  }
  return registered.factory(credentials, settings);
}

export function listProviders(): string[] {
  return [...registry.keys()];
}

/** Only adapters that can serve PDFs opt in at registration. */
export function listInvoicePdfProviders(): string[] {
  return [...registry].filter(([, provider]) => provider.invoicePdf).map(([name]) => name);
}
