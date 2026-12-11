# Feature 04: Dual-Mode Deal Ledger, 3-Tier AI Quote Builder & GST Billing (`/deals`) — Option X (V5-as-V1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build WinThread's Feature 04 ("Find-to-Cash" Deal Ledger at `/deals` and interactive client portal at `/portal/quote/[id]`) to Option X ("V5-shipped-as-V1") standards: event-driven pipeline auto-progression, 3-tier anchor-priced AI quotes grounded in post evidence, deterministic BigInt Luhn-mod-36 GST/UTGST/IGST & LUT export math, replay-proof cryptographic BLAKE3 client sign-off with dynamic UPI QR / deposit settlement, atomic fiscal-year GST tax invoices with Verified Review proofs, and split-attribution loss recovery with 1-click Tier-1 Downsell resuscitation.

**Architecture:** Next.js 16 App Router (`cacheComponents: true`, `partialPrefetching: true`) separating Server Component `<Suspense>` shells (`app/portal/quote/[id]/page.tsx`) from resilient Client Components (`app/deals/page.tsx`, `QuotePortalClient.tsx`) that render clean starter/preview states if Supabase env vars or sessions are absent. Server Actions (`lib/actions/deals.ts`) validate inputs with Zod v4, verify workspace access on founder routes, and enforce atomic PostgreSQL state transitions under consolidated RLS (`workspace_id` isolation). Pure, isomorphic domain engines (`lib/deals/gst-engine.ts`, `lib/deals/crypto-seal.ts`, `lib/deals/quote-generator.ts`) execute all tax, BLAKE3, UPI, and pricing math without Node-only imports or mocks.

**Tech Stack:** Next.js 16.4.6 (Turbopack), React 19.3.0, TypeScript 5 (strict), Tailwind CSS 4.3.3, Supabase SSR 0.12.7, Zod 4.6.7, Lucide React 1.73.0, Vitest 5.1.1, `@noble/hashes` (`^2.5.0`), `uqr` (`^0.1.3`).

**Spec:** `docs/features/04-deal-ledger.md`, `docs/PRD.md` (§3 Screen 4), `docs/DATABASE.md` (`threads`, `quotes`, `invoices`, `outcomes`, `verified_reviews`, `events`, `event_log`), `docs/research/08-feature-04-deal-ledger-and-live-cockpit-orchestration.md`, `AGENTS.md` (§3 Option X Invariant).

---

## Global Constraints

- **Next.js 16 App Router & Cache Components (`next.config.ts`, `node_modules/next/dist/docs/`):**
  - `next.config.ts` sets `cacheComponents: true` and `partialPrefetching: true`. Dynamic route `app/portal/quote/[id]/page.tsx` MUST remain a Server Component wrapping an `async` loader (`await params`) inside `<Suspense>`, passing plain `quoteId: string` props into Client Component `<QuotePortalClient />`. Never use `use(params)` bare at page root or `new Date()`/`Date.now()` in initial render state/fixtures (use static deterministic ISO strings for starter fixtures to prevent build/hydration errors).
  - Read `?token=` in `QuotePortalClient` inside `useEffect(() => new URLSearchParams(window.location.search).get('token'))`.
- **Vercel SSR Resilience Invariant (Post-Mortem `ERROR 108BS75701`):** Pages and Server Actions check `hasSupabaseEnv()` (`Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)`) and validate UUID IDs (`isUuid(id)`) BEFORE calling Supabase so preview routes (`/deals`, `/portal/quote/sample-quote-1`) never crash with Postgres `22P02` errors or throw uncaught SSR errors.
- **Isomorphic Client/Server Safety:** `lib/deals/*` modules are imported by both Client Components and Server Actions — NEVER import `node:crypto` or server-only modules inside `lib/deals/*`. Use `globalThis.crypto.getRandomValues` and `@noble/hashes/blake3.js`.
- **Option X Rules (`AGENTS.md` §3):**
  1. **NO Manual-Only Kanban:** Events auto-advance stages (`quote_sent`, `won`, `lost`). DB stage value is `'quote_sent'`; UI column header is `'Quote Sent'`. Mode B CRM sync indicator in `DealBoard` is strictly a static `"Phase 1.5"` placeholder (`PROJECT-STATE.md` D7).
  2. **NO Single-Tier Flat Quotes:** AI Quote Builder generates strictly 3 anchored tiers (`core_pilot < recommended < full_retainer`), citing prospect post pain points and SAC code `998314`.
  3. **NO Password-Walled Portals & Zero Double-Sign/Fraud:** `/portal/quote/[id]?token=...` validates immutable 256-bit `portal_token` via timing-safe comparison, guards `signClientQuote` atomically (`WHERE status IN ('draft','sent') AND signed_at IS NULL AND expires_at > NOW()`), and disallows `export_lut` 0% GST whenever `currency === 'INR'` or an Indian `clientGstin` is provided.
  4. **NO Manual Tax Inputs & Integer Paise Precision:** Luhn-mod-36 GSTIN validation, `CGST + SGST` (states), `CGST + UTGST` (Union Territories without legislature: `'04'`, `'25'`, `'26'`, `'31'`, `'35'`, `'38'`), `IGST` (inter-state), and `0% LUT` (export USD) computed in exact `BigInt` basis-point integer arithmetic.
  5. **NO Dead-End Loss Logging:** `Lost` requires split binary attribution (`lead_fit_failure` vs `execution_failure`). `execution_failure` keeps MDIE weights intact, records `event_log`, and exposes `launchDownsellQuote` (`Price Too High`) to recover stalled deals.
- **Stated New Dependencies (`CLAUDE.md`):**
  - `@noble/hashes` (`^2.5.0`): Zero-dependency audited BLAKE3 hashing (`signoff_hash CHAR(64)`, `verified_reviews.hash CHAR(64)`). Node built-in `crypto` lacks BLAKE3.
  - `uqr` (`^0.1.3`): Zero-dependency TypeScript SVG QR code generator for NPCI UPI dynamic QR (`<= ₹1,00,000` deposit/settlement) and Verified Review verification QRs.
- **Reality Grounding Invariant:** Verified only after `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build` pass AND live deployed routes return HTTP 200 with full HTML body free of Next error digests (`__next_error__` / `ERROR 108BS75701`).

---

## File Structure

```text
supabase/
  └── migrations/
      └── 20261211_deal_ledger_option_x.sql      # Idempotent core tables/RLS + Option X columns, threads stage bridge, outcomes downsell support, and atomic invoice_sequences RPC
lib/
  ├── supabase/
  │   └── server.ts                              # Modify: export hasSupabaseEnv(), hasServiceRoleEnv(), safe cookie setAll try/catch, and createServiceRoleClient()
  ├── validations/
  │   └── deals.ts                               # Zod v4 schemas for quote creation, client signing, invoice conversion, loss logging, and downsell launch
  └── deals/
      ├── gst-engine.ts                          # Luhn-mod-36 GSTIN validator, 37+ state/UT code registry (SGST vs UTGST), BigInt bps math, HSN/SAC breakdown
      ├── crypto-seal.ts                         # Isomorphic BLAKE3 (signoff & verified review), CSPRNG hex token, timingSafeEqualHex, UPI URI & QR SVG
      └── quote-generator.ts                     # 3-tier anchor SOW builder citing prospect post evidence + SAC 998314 + Tier-1 downsell rescue builder
  └── actions/
      └── deals.ts                               # Server actions with verifyWorkspaceAccess & atomic guards: getDealsLedger, createAnchoredQuote, getPublicQuoteByToken, signClientQuote, convertSignedQuoteToInvoice, markInvoicePaid, logDealLossAndResuscitate, launchDownsellQuote
types/
  └── deals.ts                                   # Complete TS domain contracts + DTOs (PublicQuoteDTO strips sensitive tokens/IPs)
components/
  └── deals/
      ├── DealBoard.tsx                          # Event-driven 4-stage board (Qualified | Quote Sent | Won | Lost) + liquidity metrics + static Phase 1.5 Mode B badge
      ├── DealCard.tsx                           # Deal card with post evidence, portal deep-link dispatch (WhatsApp/Email), 1-click Invoice & Downsell CTAs
      ├── AiQuoteBuilderModal.tsx                # 3-tier SOW editor, live GSTIN checksum badge, preview & publish portal link
      ├── LossReasonModal.tsx                    # Mandatory split attribution (Lead Fit vs Execution) + immediate Tier-1 Downsell rescue launch CTA
      ├── InvoicePrintModal.tsx                # Statutory GST/UTGST/IGST/LUT Tax Invoice view with HSN/SAC breakdown, IRN/ACK placeholders, Verified Review QR & print CSS
      └── QuotePortalClient.tsx                # Interactive client portal: tier switcher, live GST recalc, typed e-sign + BLAKE3 seal + dynamic UPI QR (<= ₹1L deposit fallback)
app/
  ├── outreach/
  │   └── page.tsx                               # Modify: add header navigation link to /deals
  ├── deals/
  │   └── page.tsx                               # /deals resilient client cockpit page (Mode A)
  └── portal/
      └── quote/
          └── [id]/
              └── page.tsx                       # Server <Suspense> shell wrapping QuotePortalClient (no bare use(params))
tests/
  ├── unit/
  │   ├── db-schema-constraints.test.ts          # Modify: assert 20261211_deal_ledger_option_x.sql schema invariants
  │   ├── gst-engine.test.ts                     # Luhn-mod-36 GSTIN, SGST vs UTGST, IGST, USD LUT 0%, BigInt rounding, export fraud rejection
  │   ├── crypto-seal.test.ts                    # BLAKE3 64-hex determinism, tamper detection, timingSafeEqualHex, UPI URI cap & SVG QR
  │   ├── quote-generator.test.ts                # 3-tier anchor monotonicity, pain-point citation, SAC 998314, downsell tier
  │   ├── deals-actions.test.ts                  # Auth/verifyWorkspaceAccess, double-sign 409 guard, atomic invoice RPC idempotency, downsell launch, split loss MDIE guard
  │   ├── deal-board.test.tsx                    # DealBoard, AiQuoteBuilderModal GSTIN feedback, LossReasonModal binary gate + downsell trigger
  │   └── quote-portal.test.tsx                  # Client portal tier switch, GST recalc, BLAKE3 e-sign, UPI QR & ₹1L deposit mode
  └── integration/
      └── deals-flow.test.ts                     # End-to-end signal -> 3-tier quote -> BLAKE3 sign -> invoice -> paid verified review + loss downsell rescue
```

---

## Tasks

### Task 0: Dependencies, Supabase Admin Helper & Authoritative Schema Migration

**Files:**
- Modify: `package.json` (via `npm install`)
- Modify: `lib/supabase/server.ts`
- Create: `supabase/migrations/20261211_deal_ledger_option_x.sql`
- Modify: `tests/unit/db-schema-constraints.test.ts`

- [ ] **Step 1: Install `@noble/hashes` and `uqr`**
```powershell
npm install @noble/hashes uqr
```
Verify exact ESM import path for BLAKE3 and UQR in Node/Vitest:
```powershell
node -e "import('@noble/hashes/blake3.js').then(m => console.log('blake3:', m.blake3(new Uint8Array([1])).length))" ; node -e "import('uqr').then(m => console.log('uqr:', typeof m.renderSVG))"
```

- [ ] **Step 2: Harden `lib/supabase/server.ts`**
Update `lib/supabase/server.ts` (keep `createServerClient` backwards-compatible for existing tests and actions):
- Export `hasSupabaseEnv(): boolean` (`Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)`).
- Export `hasServiceRoleEnv(): boolean` (`Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)`).
- Wrap `cookieStore.set(name, value, options)` inside `try { ... } catch {}` so Server Components calling `createServerClient()` never throw when setting cookies read-only.
- Export `async function createServiceRoleClient()` using `createClient` from `@supabase/supabase-js` with `{ auth: { autoRefreshToken: false, persistSession: false } }` strictly for public portal verification and background system writes.

- [ ] **Step 3: Write `supabase/migrations/20261211_deal_ledger_option_x.sql`**
Must ensure all required tables and columns exist idempotently regardless of prior bootstrap state:
1. Ensure core tables `quotes`, `invoices`, `outcomes`, `verified_reviews` (`CREATE TABLE IF NOT EXISTS ...` matching `docs/DATABASE.md` §2.1) with `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` and `workspace_isolation` (`NULLIF(auth.jwt() ->> 'workspace_id', '')::uuid`).
2. Reconcile `threads` schema divergence (`docs/DATABASE.md` vs `lib/actions/setup.ts` / `threads.ts` / `outreach.ts`):
   - `ALTER TABLE IF EXISTS threads` adding `IF NOT EXISTS`: `stage TEXT NOT NULL DEFAULT 'discovered'`, `status TEXT DEFAULT 'new'`, `author TEXT`, `author_email TEXT`, `author_phone TEXT`, `author_company TEXT`, `title TEXT`, `content TEXT`, `thread_url TEXT`, `match_score INTEGER`, `match_reason TEXT`, `matched_keywords TEXT[] NOT NULL DEFAULT '{}'`, `client_gstin TEXT`, `place_of_supply TEXT`, `approved_at TIMESTAMPTZ`, `contacted_at TIMESTAMPTZ`, `contact_method TEXT`.
   - Backfill: `UPDATE threads SET stage = 'approved' WHERE status = 'approved' AND stage = 'discovered';`
   - Update `weights_channel_check` constraint on `weights` to allow `'reddit'`, `'hackernews'`, `'bluesky'`, `'linkedin'`, `'twitter'`, `'email'`, `'other'`.
3. Add Option X columns to `workspaces` (`upi_vpa TEXT`, `legal_address TEXT`).
4. Add Option X columns to `quotes` (`portal_token TEXT UNIQUE`, `client_name TEXT`, `client_email TEXT`, `client_phone TEXT`, `company_name TEXT`, `selected_tier TEXT DEFAULT 'recommended' CHECK (selected_tier IN ('core_pilot', 'recommended', 'full_retainer'))`, `pricing_tiers JSONB NOT NULL DEFAULT '[]'`, `signer_name TEXT`, `signer_ip TEXT`, `signer_user_agent TEXT`, `downsell_parent_quote_id UUID REFERENCES quotes(id) ON DELETE SET NULL`).
5. Add Option X columns + concurrency/idempotency locks to `invoices`:
   - Columns: `is_lut_export BOOLEAN NOT NULL DEFAULT FALSE`, `subtotal_cents INTEGER NOT NULL DEFAULT 0`, `total_cents INTEGER NOT NULL DEFAULT 0`, `currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD'))`, `payment_intent_uri TEXT`.
   - Partial unique index: `CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_unique_active_quote ON invoices (quote_id) WHERE status <> 'cancelled';`.
   - Create `invoice_sequences (workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, fiscal_year TEXT NOT NULL, last_seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (workspace_id, fiscal_year));` with RLS enabled (`workspace_isolation`) + atomic SQL RPC:
     ```sql
     CREATE OR REPLACE FUNCTION next_invoice_number(p_workspace_id UUID, p_fiscal_year TEXT)
     RETURNS TEXT
     LANGUAGE plpgsql
     SECURITY INVOKER
     AS $$
     DECLARE
       v_seq INTEGER;
     BEGIN
       INSERT INTO invoice_sequences (workspace_id, fiscal_year, last_seq)
       VALUES (p_workspace_id, p_fiscal_year, 1)
       ON CONFLICT (workspace_id, fiscal_year)
       DO UPDATE SET last_seq = invoice_sequences.last_seq + 1
       RETURNING last_seq INTO v_seq;

       RETURN 'INV-' || p_fiscal_year || '-' || LPAD(v_seq::TEXT, 4, '0');
     END;
     $$;
     ```
6. Fix `outcomes` for manual deals (`thread_id IS NULL`) & downsell retries:
   - `ALTER TABLE IF EXISTS outcomes ALTER COLUMN thread_id DROP NOT NULL;`
   - `ALTER TABLE IF EXISTS outcomes ADD COLUMN IF NOT EXISTS quote_id UUID REFERENCES quotes(id) ON DELETE CASCADE, ADD COLUMN IF NOT EXISTS sub_reason TEXT, ADD COLUMN IF NOT EXISTS downsell_triggered BOOLEAN NOT NULL DEFAULT FALSE;`
   - `ALTER TABLE IF EXISTS outcomes DROP CONSTRAINT IF EXISTS outcomes_thread_id_type_key;`
   - `CREATE UNIQUE INDEX IF NOT EXISTS idx_outcomes_quote_type ON outcomes(quote_id, type) WHERE quote_id IS NOT NULL;`

- [ ] **Step 4: Update `tests/unit/db-schema-constraints.test.ts`**
Assert `20261211_deal_ledger_option_x.sql` includes:
- `upi_vpa`, `legal_address`, `portal_token`, `pricing_tiers`, `selected_tier`, `downsell_parent_quote_id`, `client_phone`, `company_name`
- `invoice_sequences`, `next_invoice_number`, `idx_invoices_unique_active_quote`
- `DROP NOT NULL` on `outcomes.thread_id`, `sub_reason`, `downsell_triggered`
- `matched_keywords`, `stage` backfill on `threads`, `weights_channel_check`

- [ ] **Step 5: Run Vitest on `tests/unit/db-schema-constraints.test.ts` and commit Task 0**

---

### Task 1: Domain Contracts & Zod v4 Validation (`types/deals.ts` & `lib/validations/deals.ts`)

**Files:**
- Create: `types/deals.ts`
- Create: `lib/validations/deals.ts`

**Interfaces:**
- Produces (`types/deals.ts`):
  - `DealStage = 'qualified' | 'quote_sent' | 'won' | 'lost'`
  - `DealSource = 'winthread_signal' | 'manual_import' | 'crm_sync'`
  - `QuoteTierKey = 'core_pilot' | 'recommended' | 'full_retainer'`
  - `SupportedCurrency = 'INR' | 'USD'`
  - `SupplyType = 'intra_state' | 'inter_state' | 'export_lut'`
  - `QuoteLineItem`: `{ id: string; description: string; qty: number; unitPriceCents: number; hsnSac: string; gstRate: number }`
  - `QuoteTierOption`: `{ key: QuoteTierKey; label: string; badge?: string; tagline: string; deliveryDays: number; lineItems: QuoteLineItem[]; subtotalCents: number; recommended?: boolean }`
  - `HsnItemTaxBreakdown`: `{ hsnSac: string; description: string; taxableValueCents: number; cgstCents: number; sgstOrUtgstCents: number; igstCents: number; gstRate: number }`
  - `TaxBreakdown`: `{ supplyType: SupplyType; stateTaxLabel: 'SGST' | 'UTGST'; supplierStateCode: string; recipientStateCode: string; cgstRate: number; stateTaxRate: number; igstRate: number; cgstCents: number; stateTaxCents: number; igstCents: number; totalTaxCents: number; subtotalCents: number; grandTotalCents: number; hsnSacPerItem: HsnItemTaxBreakdown[]; statutoryDisclaimer?: string }`
  - `GstCalculationInput`: `{ supplierStateCode?: string | null; clientGstin?: string | null; placeOfSupply?: string | null; currency: SupportedCurrency; lineItems?: QuoteLineItem[]; subtotalCents?: number }`
  - `GstValidationResult`: `{ valid: boolean; stateCode?: string; stateName?: string; isUtWithoutLegislature?: boolean; pan?: string; error?: string }`
  - `QuoteRecord`: `{ id: string; threadId: string | null; workspaceId: string; portalToken: string; signoffHash: string; status: 'draft' | 'sent' | 'signed' | 'expired'; source: DealSource; clientName: string; clientEmail: string | null; clientPhone: string | null; companyName: string; clientGstin: string | null; placeOfSupply: string; currency: SupportedCurrency; selectedTier: QuoteTierKey; tiers: QuoteTierOption[]; lineItems: QuoteLineItem[]; subtotalCents: number; totalCents: number; taxBreakdown: TaxBreakdown; signerName?: string | null; sentAt?: string | null; signedAt?: string | null; expiresAt: string; downsellParentQuoteId?: string | null; createdAt: string }`
  - `PublicQuoteDTO`: `Omit<QuoteRecord, 'portalToken' | 'workspaceId' | 'threadId'>` (safe client-side projection stripping internal IDs & tokens!)
  - `InvoiceRecord`: `{ id: string; quoteId: string; workspaceId: string; invoiceNumber: string; gstJson: TaxBreakdown; isLutExport: boolean; subtotalCents: number; totalCents: number; currency: SupportedCurrency; status: 'draft' | 'issued' | 'paid' | 'cancelled'; paymentIntentUri: string | null; verifiedReviewHash?: string | null; irn: string | null; ackNo: string | null; issuedAt: string | null; paidAt: string | null; createdAt: string }`
  - `LossCategory = 'lead_fit_failure' | 'execution_failure'`
  - `LeadFitSubReason = 'wrong_persona' | 'no_budget' | 'invalid_contact' | 'not_in_market'`
  - `ExecutionSubReason = 'price_too_high' | 'slow_followup' | 'scope_mismatch'`
  - `LossAttributionPayload`: `{ workspaceId: string; threadId?: string | null; quoteId?: string | null; category: LossCategory; subReason: LeadFitSubReason | ExecutionSubReason; flaggedFields?: Array<'pricing' | 'copy' | 'both'> }`
  - `CreateAnchoredQuoteInput`: `{ workspaceId: string; threadId?: string | null; clientName: string; clientEmail: string; companyName: string; clientPhone?: string | null; clientGstin?: string | null; placeOfSupply: string; currency: SupportedCurrency; tiers: QuoteTierOption[]; selectedTier?: QuoteTierKey }`
  - `LaunchDownsellQuoteInput`: `{ workspaceId: string; parentQuoteId?: string | null; threadId?: string | null; downsellTier: QuoteTierOption; clientName: string; clientEmail: string; companyName: string; clientPhone?: string | null; clientGstin?: string | null; placeOfSupply: string; currency: SupportedCurrency }`
  - `DealBoardItem`: `{ id: string; threadId: string | null; workspaceId: string; clientName: string; companyName: string; clientEmail: string | null; clientPhone: string | null; clientGstin: string | null; placeOfSupply: string; source: DealSource; stage: DealStage; currency: SupportedCurrency; dealValueCents: number; signalTitle?: string; signalExcerpt?: string; signalUrl?: string; matchedKeywords?: string[]; quoteId?: string | null; portalToken?: string | null; quoteSignoffHash?: string | null; quoteStatus?: 'draft' | 'sent' | 'signed' | 'expired'; selectedTier?: QuoteTierKey; tiers?: QuoteTierOption[]; taxBreakdown?: TaxBreakdown; invoiceId?: string | null; invoiceNumber?: string | null; invoiceStatus?: 'draft' | 'issued' | 'paid' | 'cancelled'; verifiedReviewHash?: string | null; paymentIntentUri?: string | null; lossCategory?: LossCategory | null; lossSubReason?: string | null; downsellAvailable?: boolean; updatedAt: string }`

- [ ] **Step 1: Write `types/deals.ts`**
- [ ] **Step 2: Write `lib/validations/deals.ts` using Zod v4 idioms (`z.email()`, `z.enum(...)`, `.issues` error formatting, non-empty trimmed string IDs so preview fixtures `'default-workspace'` pass validation while DB UUID queries are guarded explicitly via `isUuid()`)**
- [ ] **Step 3: Run `npx tsc --noEmit` to verify strict compilation and commit Task 1**

---

### Task 2: Deterministic India GST Engine & Isomorphic BLAKE3 + UPI Engine

**Files:**
- Create: `lib/deals/gst-engine.ts`
- Create: `lib/deals/crypto-seal.ts`
- Test: `tests/unit/gst-engine.test.ts`
- Test: `tests/unit/crypto-seal.test.ts`

**Interfaces:**
- Produces (`lib/deals/gst-engine.ts`):
  - `INDIAN_STATE_CODES: Record<string, string>` (`'01'` Jammu & Kashmir through `'38'` Ladakh, `'97'` Other Territory, `'99'` Centre Jurisdiction)
  - `UT_WITHOUT_LEGISLATURE: ReadonlySet<string>` (`'04'`, `'25'`, `'26'`, `'31'`, `'35'`, `'38'`)
  - `validateGstin(gstin: string): GstValidationResult` (Luhn-mod-36 checksum + state lookup)
  - `extractStateCodeFromGstin(gstin?: string | null): string | null`
  - `getIndianFiscalYear(date?: Date): string` (e.g., Jan–Mar `2026` -> `'2025-26'` or `'FY26-27'` concise format matching Rule 46 — lock format `'2026-27'` starting Apr 1!)
  - `calculateGstBreakdown(input: GstCalculationInput): TaxBreakdown`
    - Strict Precedence & Fraud Prevention:
      1. Validate bounds on all quantities (`int >= 1`), `unitPriceCents` (`0 <= n <= 2_147_483_647`), `subtotalCents` (`0 <= n <= 2_147_483_647`); throw explicit RangeError on negative/NaN/overflow.
      2. If `currency === 'USD'`, supply MUST be `export_lut` (unless invalid domestic mix — `0%` GST + statutory disclaimer `"SUPPLY MEANT FOR EXPORT UNDER LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX"`).
      3. If `currency === 'INR'`: NEVER permit `export_lut` even if `placeOfSupply === 'EXPORT'` (prevents domestic 18% tax evasion!). Derive `recipientStateCode`: valid `clientGstin.slice(0, 2)` takes precedence -> else valid 2-digit `placeOfSupply` in `INDIAN_STATE_CODES` -> else throw `Error('Valid 2-digit Indian Place of Supply state code required for INR invoices')`.
      4. `supplierStateCode`: defaults to valid `input.supplierStateCode` or throws if invalid 2-digit code when domestic.
      5. Integer `BigInt` half-up basis-point math per line item (or synthetic 18% single item when `subtotalCents` only is provided):
         - Intra-state (`supplierStateCode === recipientStateCode`): `halfBps = BigInt(rate) * 50n`; `cgst = Number((amt * halfBps + 5000n) / 10000n)`; `stateTax = Number((amt * halfBps + 5000n) / 10000n)`; `stateTaxLabel = UT_WITHOUT_LEGISLATURE.has(recipientStateCode) ? 'UTGST' : 'SGST'`; `totalTax = cgst + stateTax`.
         - Inter-state (`supplierStateCode !== recipientStateCode`): `fullBps = BigInt(rate) * 100n`; `igst = Number((amt * fullBps + 5000n) / 10000n)`; `totalTax = igst`.
  - `formatCurrencyCents(cents: number, currency: SupportedCurrency): string`
- Produces (`lib/deals/crypto-seal.ts` — 100% isomorphic, NO `node:crypto`):
  - `computeQuoteSignoffHash(params: { quoteId: string; clientGstin: string; lineItemsJson: string; totalCents: number; signedAt: string }): string` (`blake3` of `${quoteId}||${clientGstin || 'UNREGISTERED'}||${lineItemsJson}||${totalCents}||${signedAt}`)
  - `computeVerifiedReviewHash(params: { dealId: string; amountCents: number; outcome: 'won' | 'lost'; timestamp: string; nonceHex: string }): string` (`blake3` of `${dealId}||${amountCents}||${outcome}||${timestamp}||${nonceHex}`)
  - `generateSecureTokenHex(byteLength?: number): string` (`globalThis.crypto.getRandomValues`)
  - `timingSafeEqualHex(a: string, b: string): boolean` (fixed-length XOR accumulator safe in browser & Node)
  - `UPI_NPCI_LIMIT_CENTS = 10_000_000` (₹1,00,000.00)
  - `buildUpiPaymentUri(params: { vpa?: string | null; payeeName: string; amountCents: number; invoiceNumber: string; note?: string }): string | null` (returns `null` if `!vpa?.trim()` or `amountCents <= 0` or `amountCents > UPI_NPCI_LIMIT_CENTS`; strips `&`/`=`/`?` from `note` truncated to 50 chars; formats `am` strictly with `.toFixed(2)`; includes `tr=${invoiceNumber}`)
  - `renderUpiQrSvg(upiUri: string): string` (`uqr`'s `renderSVG`)

- [ ] **Step 1: Write failing tests (`tests/unit/gst-engine.test.ts` & `tests/unit/crypto-seal.test.ts`)**
Test vectors:
- `'27AAPFU0939F1ZV'` (Maharashtra `27`), `'36AAAAA0000A1Z3'` (Telangana `36`), `'29ABCDE1234F1ZW'` (Karnataka `29`) valid; `'36AAAAA0000A1Z5'` rejected; negative/overflow throws.
- Intra-state `36` -> `36` (`subtotalCents: 1000000`): `cgstCents === 90000`, `stateTaxCents === 90000`, `stateTaxLabel === 'SGST'`, `totalTaxCents === 180000`.
- Intra-UT `04` -> `04` (Chandigarh): `stateTaxLabel === 'UTGST'`.
- Odd-paisa BigInt rule (`105` @ 18% intra-state): `cgstCents === 9`, `stateTaxCents === 9`, `totalTaxCents === 18`, `cgstCents + stateTaxCents === totalTaxCents`.
- Inter-state `36` -> `27`: `igstCents === 180000`, `cgstCents === 0`, `stateTaxCents === 0`.
- Domestic `INR` with `placeOfSupply: 'EXPORT'` throws error (anti-fraud!).
- `USD` currency -> `export_lut`, `totalTaxCents === 0`, statutory LUT disclaimer present.
- Crypto: 64-hex BLAKE3 deterministic hashes, tamper flips digest, `timingSafeEqualHex`, `buildUpiPaymentUri` returns valid `upi://pay?...` for ₹45,000 and returns `null` when `vpa` empty or amount exceeds ₹1,00,000 (`10000001` paise).

- [ ] **Step 2: Run tests to verify RED**
- [ ] **Step 3: Implement `lib/deals/gst-engine.ts` and `lib/deals/crypto-seal.ts`**
- [ ] **Step 4: Run tests to verify GREEN and commit Task 2**

---

### Task 3: Context-Injected 3-Tier AI Quote & Downsell Generator (`lib/deals/quote-generator.ts`)

**Files:**
- Create: `lib/deals/quote-generator.ts`
- Test: `tests/unit/quote-generator.test.ts`

**Interfaces:**
- Consumes: `types/deals.ts`
- Produces:
  - `generateAnchoredQuoteTiers(input: { prospectCompany: string; prospectPostTitle?: string; prospectPostContent?: string; agencyServices: string[]; currency: SupportedCurrency }): QuoteTierOption[]`
  - `generateDownsellRescueQuote(originalTiers: QuoteTierOption[], prospectCompany: string, currency: SupportedCurrency): QuoteTierOption`

- [ ] **Step 1: Write failing tests (`tests/unit/quote-generator.test.ts`)**
Test: 3 monotonic tiers (`core_pilot < recommended < full_retainer`), pain keywords from post injected into line item descriptions, all items carry `hsnSac: '998314'` and `gstRate: currency === 'INR' ? 18 : 0`, `generateDownsellRescueQuote` outputs ~50% of `core_pilot` price with 14-day scope.
- [ ] **Step 2: Run test (RED) -> implement `lib/deals/quote-generator.ts` -> run test (GREEN) -> commit Task 3**

---

### Task 4: Server Actions with Security, Concurrency & Downsell Logic (`lib/actions/deals.ts`)

**Files:**
- Create: `lib/actions/deals.ts`
- Test: `tests/unit/deals-actions.test.ts`

**Interfaces:**
- Consumes: `lib/supabase/server.ts`, `lib/validations/deals.ts`, `lib/deals/gst-engine.ts`, `lib/deals/crypto-seal.ts`, `lib/deals/quote-generator.ts`, `types/deals.ts`
- Produces:
  - `getDealsLedger(workspaceId: string): Promise<{ success: boolean; deals: DealBoardItem[]; workspaceGstin?: string | null; workspaceStateCode?: string | null; workspaceUpiVpa?: string | null; error?: string }>`
  - `createAnchoredQuote(input: CreateAnchoredQuoteInput): Promise<{ success: boolean; quote?: QuoteRecord; portalUrl?: string; error?: string }>`
  - `getPublicQuoteByToken(quoteId: string, token: string): Promise<{ success: boolean; quote?: PublicQuoteDTO; workspace?: { name: string; gstin: string | null; stateCode: string | null; upiVpa: string | null; legalAddress: string | null }; error?: string }>`
  - `signClientQuote(input: { quoteId: string; token: string; selectedTier: QuoteTierKey; signerName: string; clientGstin?: string; placeOfSupply?: string }): Promise<{ success: boolean; signoffHash?: string; quote?: PublicQuoteDTO; error?: string }>`
  - `convertSignedQuoteToInvoice(quoteId: string, workspaceId: string): Promise<{ success: boolean; invoice?: InvoiceRecord; error?: string }>`
  - `markInvoicePaid(invoiceId: string, workspaceId: string): Promise<{ success: boolean; invoice?: InvoiceRecord; verifiedReviewHash?: string; error?: string }>`
  - `logDealLossAndResuscitate(payload: LossAttributionPayload): Promise<{ success: boolean; weightDelta?: Record<string, unknown>; downsellTier?: QuoteTierOption; error?: string }>`
  - `launchDownsellQuote(input: LaunchDownsellQuoteInput): Promise<{ success: boolean; quote?: QuoteRecord; portalUrl?: string; error?: string }>`

- [ ] **Step 1: Write failing tests (`tests/unit/deals-actions.test.ts`)**
Verify every critical security & functional invariant:
1. Env/UUID guard: returns structured error cleanly when `!hasSupabaseEnv()` or non-UUID workspaceId (no Postgres `22P02` crash).
2. `verifyWorkspaceAccess` enforcement: rejects user who is neither `workspaces.owner_id` nor matching `profiles.workspace_id`.
3. `createAnchoredQuote`: assigns `portalToken = generateSecureTokenHex(32)`, unique pre-sign `signoffHash = generateSecureTokenHex(32)`, 7-day `expiresAt`, `source: 'winthread_signal' | 'manual_import'`, transitions thread `stage = 'quote_sent'`.
4. `getPublicQuoteByToken`: returns `PublicQuoteDTO` for `'sample-quote-1'` preview cleanly before hitting DB; rejects wrong/missing token via `timingSafeEqualHex`; strips `portalToken`, `workspaceId`, `threadId`, `signerIp` from response.
5. `signClientQuote`: rejects replay/double-sign (when `status === 'signed'` or `signed_at !== null`, conditional update matches 0 rows -> returns `'Quote already signed'` conflict); blocks `export_lut` spoofing on `INR` quote; safely captures `headers()` inside `try/catch`; sets BLAKE3 `signoff_hash` and transitions linked thread to `'won'`.
6. `convertSignedQuoteToInvoice`: rejects unsigned quotes; returns existing active invoice if already issued for `quoteId` (idempotency); calls `supabase.rpc('next_invoice_number', ...)` for race-free Indian FY invoice numbers; builds `paymentIntentUri` via `buildUpiPaymentUri`.
7. `markInvoicePaid`: updates invoice `status = 'paid'`, `paid_at = now`; seals `verified_reviews` (`nonce: '\\x' + nonceHex`, `deal_id: quoteId`, `hash: computeVerifiedReviewHash(...)`).
8. `logDealLossAndResuscitate`: rejects missing `category`/`subReason`; `lead_fit_failure` skips MDIE weight updates when `threadId == null` and multiplies ONLY `matched_keywords` by `0.85` (floor `0.25`) when `threadId` present; `execution_failure` leaves keyword weights untouched, logs to `event_log`, and returns `downsellTier` when `subReason === 'price_too_high'`.
9. `launchDownsellQuote`: creates rescue quote with `downsellParentQuoteId`, updates `outcomes.downsell_triggered = true`, resets thread `stage = 'quote_sent'`.

- [ ] **Step 2: Run test (RED) -> implement `lib/actions/deals.ts` -> run test (GREEN) -> commit Task 4**

---

### Task 5: Event-Driven Deal Ledger Board UI, Modals & Print Tax Invoice (`components/deals/*`)

**Files:**
- Create: `components/deals/DealBoard.tsx`
- Create: `components/deals/DealCard.tsx`
- Create: `components/deals/AiQuoteBuilderModal.tsx`
- Create: `components/deals/LossReasonModal.tsx`
- Create: `components/deals/InvoicePrintModal.tsx`
- Test: `tests/unit/deal-board.test.tsx`

- [ ] **Step 1: Write failing UI tests (`tests/unit/deal-board.test.tsx`)**
Verify:
- Renders 4 columns (`Qualified`, `Quote Sent`, `Won`, `Lost`) + liquidity KPI bar + static `"Mode B CRM Sync (Phase 1.5)"` badge.
- `AiQuoteBuilderModal` shows 3 tiers, live GSTIN validation feedback (`27AAPFU0939F1ZV` -> `'Maharashtra · IGST 18%'`), and WhatsApp/Email deep-link dispatch buttons once generated.
- `LossReasonModal` blocks `"Confirm Loss"` until `Lead Fit Failure` OR `Execution Failure` + sub-reason is selected; `Execution Failure -> Price Too High` renders `"Launch Tier-1 Downsell Rescue Quote"` button.
- `InvoicePrintModal` renders sequential invoice number, HSN/SAC table, GST split (`CGST` + `SGST/UTGST` or `IGST` or `LUT` text), IRN/ACK placeholder fields, Verified Review QR (`<svg>`), and `Print / Save PDF` trigger.

- [ ] **Step 2: Run test (RED) -> implement all 5 components -> run test (GREEN) -> commit Task 5**

---

### Task 6: Interactive Public Client Micro-Portal (`/portal/quote/[id]`)

**Files:**
- Create: `components/deals/QuotePortalClient.tsx`
- Create: `app/portal/quote/[id]/page.tsx` (Server `<Suspense>` shell wrapping `<QuotePortalClient quoteId={id} />`)
- Test: `tests/unit/quote-portal.test.tsx`

- [ ] **Step 1: Write failing tests (`tests/unit/quote-portal.test.tsx`)**
Test `<QuotePortalClient quoteId="sample-quote-1" />` directly:
- Interactive switching across `Core Pilot`, `Recommended`, `Full Retainer` updates totals live.
- Entering `'27AAPFU0939F1ZV'` updates GST display to `IGST (18%)`; `'36AAAAA0000A1Z3'` updates to `CGST (9%) + SGST (9%)`.
- Signing produces BLAKE3 verification digest badge, scannable UPI QR (`<svg>`) for totals `<= ₹1,00,000` (and `"Pay 50% Booking Deposit via UPI"` + NEFT fallback when `> ₹1,00,000`), and `"View / Print Tax Invoice"` button.

- [ ] **Step 2: Run test (RED) -> implement `QuotePortalClient.tsx` and `<Suspense>` Server wrapper `app/portal/quote/[id]/page.tsx` -> run test (GREEN) -> commit Task 6**

---

### Task 7: Main `/deals` Route, Navigation Link & End-to-End Verification

**Files:**
- Create: `app/deals/page.tsx`
- Modify: `app/outreach/page.tsx` (add compact `"Open Deal Ledger ->"` link in header bar; leave `components/threads/QuoteDrawer.tsx` untouched)
- Create: `tests/integration/deals-flow.test.ts`

- [ ] **Step 1: Write end-to-end integration test (`tests/integration/deals-flow.test.ts`)**
Covers: Signal -> 3-tier Quote -> GST intra-state (`SGST` + `UTGST`), inter-state (`IGST`), USD export (`LUT 0%`) -> BLAKE3 E-Sign (and replay rejection) -> Atomic Fiscal Year Invoice -> Mark Paid + Verified Review BLAKE3 Seal -> Split Loss (`lead_fit_failure` vs `execution_failure` + Tier-1 Downsell rescue).

- [ ] **Step 2: Implement `app/deals/page.tsx` (resilient client component with static deterministic starter `INITIAL_DEAL_ITEMS` linking sample quoted deal to `/portal/quote/sample-quote-1` + `useEffect` hydration) and link from `app/outreach/page.tsx`**

- [ ] **Step 3: Full Local Verification Gate**
```powershell
npx tsc --noEmit ; npm run lint ; npm test -- --run ; npm run build
```
Must exit `0` across all 4 checks with zero Next.js `cacheComponents` errors or warnings blocking build.

- [ ] **Step 4: Commit, Push & Verify Live Deployment Body**
```powershell
git push origin main
```
After Vercel finishes building, verify BOTH headers AND full HTML bodies (`__next_error__` / `ERROR 108BS75701` absent):
```powershell
curl.exe -s -i https://winthread.vercel.app/deals
curl.exe -s -i https://winthread.vercel.app/portal/quote/sample-quote-1
```
Update `C:\Users\kavur\Brain\wiki/Deal_Ledger_and_GST_Invoicing.md` & `log.md`, and run `node C:\Users\kavur\Brain\.scripts\wiki-lint.js`.
