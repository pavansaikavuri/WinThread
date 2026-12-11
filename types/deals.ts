export type DealStage = 'qualified' | 'quote_sent' | 'won' | 'lost';

export type DealSource = 'winthread_signal' | 'manual_import' | 'crm_sync';

export type QuoteTierKey = 'core_pilot' | 'recommended' | 'full_retainer';

export type QuoteStatus = 'draft' | 'sent' | 'signed' | 'expired';

export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'cancelled';

export type SupportedCurrency = 'INR' | 'USD';

export type SupplyType = 'intra_state' | 'inter_state' | 'export_lut';

export interface QuoteLineItem {
  id: string;
  description: string;
  qty: number;
  unitPriceCents: number;
  hsnSac: string;
  gstRate: number;
}

export interface QuoteTierOption {
  key: QuoteTierKey;
  label: string;
  badge?: string;
  tagline: string;
  deliveryDays: number;
  lineItems: QuoteLineItem[];
  subtotalCents: number;
  recommended?: boolean;
}

export interface HsnItemTaxBreakdown {
  hsnSac: string;
  description: string;
  taxableValueCents: number;
  cgstCents: number;
  sgstOrUtgstCents: number;
  igstCents: number;
  gstRate: number;
}

export interface TaxBreakdown {
  supplyType: SupplyType;
  stateTaxLabel: 'SGST' | 'UTGST';
  supplierStateCode: string;
  recipientStateCode: string;
  cgstRate: number;
  stateTaxRate: number;
  igstRate: number;
  cgstCents: number;
  stateTaxCents: number;
  igstCents: number;
  totalTaxCents: number;
  subtotalCents: number;
  grandTotalCents: number;
  hsnSacPerItem: HsnItemTaxBreakdown[];
  statutoryDisclaimer?: string;
}

export interface GstCalculationInput {
  supplierStateCode?: string | null;
  clientGstin?: string | null;
  placeOfSupply?: string | null;
  currency: SupportedCurrency;
  lineItems?: QuoteLineItem[];
  subtotalCents?: number;
}

export interface GstValidationResult {
  valid: boolean;
  stateCode?: string;
  stateName?: string;
  isUtWithoutLegislature?: boolean;
  pan?: string;
  error?: string;
}

export interface QuoteRecord {
  id: string;
  threadId: string | null;
  workspaceId: string;
  portalToken: string;
  signoffHash: string;
  status: QuoteStatus;
  source: DealSource;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  companyName: string;
  clientGstin: string | null;
  placeOfSupply: string;
  currency: SupportedCurrency;
  selectedTier: QuoteTierKey;
  tiers: QuoteTierOption[];
  lineItems: QuoteLineItem[];
  subtotalCents: number;
  totalCents: number;
  taxBreakdown: TaxBreakdown;
  signerName?: string | null;
  sentAt?: string | null;
  signedAt?: string | null;
  expiresAt: string;
  downsellParentQuoteId?: string | null;
  createdAt: string;
}

export type PublicQuoteDTO = Omit<QuoteRecord, 'portalToken' | 'workspaceId' | 'threadId'>;

export interface PublicWorkspaceSummary {
  name: string;
  gstin: string | null;
  stateCode: string | null;
  upiVpa: string | null;
  legalAddress: string | null;
}

export interface InvoiceRecord {
  id: string;
  quoteId: string;
  workspaceId: string;
  invoiceNumber: string;
  gstJson: TaxBreakdown;
  isLutExport: boolean;
  subtotalCents: number;
  totalCents: number;
  currency: SupportedCurrency;
  status: InvoiceStatus;
  paymentIntentUri: string | null;
  verifiedReviewHash?: string | null;
  irn: string | null;
  ackNo: string | null;
  issuedAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export type LossCategory = 'lead_fit_failure' | 'execution_failure';

export type LeadFitSubReason =
  | 'wrong_persona'
  | 'no_budget'
  | 'invalid_contact'
  | 'not_in_market';

export type ExecutionSubReason =
  | 'price_too_high'
  | 'slow_followup'
  | 'scope_mismatch';

export interface LossAttributionPayload {
  workspaceId: string;
  threadId?: string | null;
  quoteId?: string | null;
  category: LossCategory;
  subReason: LeadFitSubReason | ExecutionSubReason;
  flaggedFields?: Array<'pricing' | 'copy' | 'both'>;
}

export interface CreateAnchoredQuoteInput {
  workspaceId: string;
  threadId?: string | null;
  clientName: string;
  clientEmail: string;
  companyName: string;
  clientPhone?: string | null;
  clientGstin?: string | null;
  placeOfSupply: string;
  currency: SupportedCurrency;
  tiers: QuoteTierOption[];
  selectedTier?: QuoteTierKey;
}

export interface LaunchDownsellQuoteInput {
  workspaceId: string;
  parentQuoteId?: string | null;
  threadId?: string | null;
  downsellTier: QuoteTierOption;
  clientName: string;
  clientEmail: string;
  companyName: string;
  clientPhone?: string | null;
  clientGstin?: string | null;
  placeOfSupply: string;
  currency: SupportedCurrency;
}

export interface SignClientQuoteInput {
  quoteId: string;
  token: string;
  selectedTier: QuoteTierKey;
  signerName: string;
  clientGstin?: string;
  placeOfSupply?: string;
}

export interface DealBoardItem {
  id: string;
  threadId: string | null;
  workspaceId: string;
  clientName: string;
  companyName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  clientGstin: string | null;
  placeOfSupply: string;
  source: DealSource;
  stage: DealStage;
  currency: SupportedCurrency;
  dealValueCents: number;
  signalTitle?: string;
  signalExcerpt?: string;
  signalUrl?: string;
  matchedKeywords?: string[];
  quoteId?: string | null;
  portalToken?: string | null;
  quoteSignoffHash?: string | null;
  quoteStatus?: QuoteStatus;
  selectedTier?: QuoteTierKey;
  tiers?: QuoteTierOption[];
  taxBreakdown?: TaxBreakdown;
  invoiceId?: string | null;
  invoiceNumber?: string | null;
  invoiceStatus?: InvoiceStatus;
  verifiedReviewHash?: string | null;
  paymentIntentUri?: string | null;
  lossCategory?: LossCategory | null;
  lossSubReason?: string | null;
  downsellAvailable?: boolean;
  updatedAt: string;
}
