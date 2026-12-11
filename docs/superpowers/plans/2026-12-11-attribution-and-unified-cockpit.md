# Feature 05 (Closed-Loop Attribution & Bayesian Weight Tuner) + Unified Cockpit Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship WinThread's Feature 05 (Closed-Loop Damped Bayesian Weight Tuner, HMAC-SHA256 Outcome Webhook, Inline `/threads` Multiplier Badges, and `/attribution` Learning Cockpit) AND unify all WinThread internal screens (`/`, `/setup`, `/threads`, `/outreach`, `/deals`, `/attribution`) under one cohesive dark-cockpit application shell with an ordered 5-stage Revenue Pipeline Navbar.

**Architecture:**
1. **Pure Bayesian Math Engine (`lib/attribution/bayesian-tuner.ts`):** Uses a seeded-prior Damped Bayesian model:
   $$\alpha_0 = \frac{W_{\text{initial}}}{2.5} \times 10, \qquad W_j = \text{clamp}\left(\frac{\alpha_0 + S^+_j}{10 + S^+_j + S^-_{\text{fit}, j}} \times 2.5, \; 0.25, \; 2.50\right)$$
   - At $W_{\text{initial}} = 1.00$ ($\alpha_0 = 4.0$): $(0,0) \rightarrow 1.00$, positive signal strictly boosts toward $2.50$ cap, fit failure strictly penalizes toward $0.25$ floor.
   - At non-1.00 channel priors (`reddit: 1.20` $\rightarrow \alpha_0 = 4.8$; `bluesky: 0.90` $\rightarrow \alpha_0 = 3.6$): first positive signal strictly boosts (`1.20 -> 1.26`), first failure strictly drops (`0.90 -> 0.82`).
   - Multi-speed deltas: `outreach.replied` / `call.completed` = $+0.50$; `invoice.paid` / `deal.won` = $+2.0 \times \log_{10}(\max(10, \text{inrMajorEquivalent}))$ (normalizing USD $\times 85$ so deals across currencies weight consistently, and $0$ value uses $+0.50$ non-revenue win); `signal.rejected` / `deal.lost (lead_fit_failure)` = $+1.0$ to $S^-_{\text{fit}}$; `deal.lost (execution_failure)` = **$+0.0$ weight penalty** (never touches `keyword_weights`!).
2. **Webhook & Atomic Event Ingestion (`lib/actions/attribution.ts` + `app/api/webhooks/outcome/route.ts`):** Zod v4 validated attribution actions enforcing `verifyWorkspaceAccess` + fail-closed `WINTHREAD_WEBHOOK_SECRET` (`>= 32` chars), raw-body `${timestamp}.${rawBody}` HMAC-SHA256 verification (`timingSafeEqual`, `/^\d{10}$/` Unix seconds `<= 300s` skew), and atomic composite-key idempotency (`PRIMARY KEY (workspace_id, idempotency_key)` on `webhook_receipts` before any weight mutation).
3. **Unified 5-Stage Cockpit Shell (`app/layout.tsx`, `app/globals.css`, `components/layout/AppShellNav.tsx`, `app/page.tsx`):** Enables Tailwind v4 class-based dark mode via `@custom-variant dark (&:where(.dark, .dark *));`, fixes Geist typography and `"WinThread — Signal-to-Cash Revenue OS"` metadata, replaces cold `/` redirect with a 5-Stage Revenue Command Hub, wraps `<AppShellNav />` in `<Suspense fallback={null}>` (`cacheComponents: true` safe), harmonizes `/setup`, `/threads`, `/outreach`, `/deals`, and `/attribution` in one `max-w-6xl` dark cockpit while keeping `/portal/quote/*` clean light executive paper (`print:hidden` nav). Also updates `docs/PROJECT-STATE.md` Decision D5 note cleanly.

**Tech Stack:** Next.js 16.4.6 (Turbopack, `cacheComponents: true`), React 19.3.0, TypeScript 5 (strict), Tailwind CSS 4.3.3, Supabase SSR 0.12.7, Zod 4.6.7, Lucide React 1.73.0, Vitest 5.1.1.

**Spec:** `docs/features/05-closed-loop-attribution.md`, `docs/PRD.md` (§4.1 Webhook HMAC, §5 Closed Loop), `docs/DATABASE.md`, `AGENTS.md` (§3 Option X).

---

## Global Constraints

- **Next.js 16 `cacheComponents: true`:** Wrap `<AppShellNav />` inside `<Suspense fallback={null}>` in `app/layout.tsx`; replace `new Date()` at module scope inside `app/outreach/page.tsx` (`INITIAL_APPROVED_THREADS`) with static ISO timestamps (`'2026-12-01T10:00:00.000Z'`); keep `app/threads/page.tsx` and `app/attribution/page.tsx` resilient `'use client'` routes with deterministic preview fixtures + `useEffect` hydration so Vitest renders synchronously and Vercel edge never throws `ERROR 108BS75701`.
- **Tailwind CSS v4 Dark Mode:** Add `@custom-variant dark (&:where(.dark, .dark *));` in `app/globals.css` AND convert `/setup` and `/threads` cards/inputs directly to explicit `neutral-950` / `neutral-900` / `neutral-100` surfaces so isolated Vitest components & light-OS browsers stay dark-cockpit cohesive.
- **Test Contract Safety:**
  - Never mutate/upsert `keyword_weights` on `execution_failure` (`tests/unit/deals-actions.test.ts` line 479) or `dismissThread(..., 'outdated')` (`tests/unit/threads-actions.test.ts` line 92).
  - Never block non-UUID workspace IDs inside `approveThread` / `dismissThread` (`threads-actions.test.ts` uses `'ws-123'`); pass `ignoreDuplicates: true` in `setup.ts` `keyword_weights` upsert so re-setup never erases learned weights.
  - Keep existing accessible labels (`Scan Website`, `Copy Reply`, `Generate Quote`, `Scan Channels Now`, `Add...` placeholders) and make all new props on `ThreadCard` / `FeedToolbar` strictly optional.
- **Database Schema Safety:** Map `weight_change_log.outcome_type` cleanly OR expand its `CHECK` constraint + default `outcome_count DEFAULT 1`, add `apply_bayesian_weight_delta` SQL RPC for race-free pinned-aware updates, and lock `webhook_receipts` with `PRIMARY KEY (workspace_id, idempotency_key)` + default-deny write RLS.

---

## File Structure

```text
docs/
  └── PROJECT-STATE.md                              # Modify: note D5 amended — /attribution Learning Loop shipped in V1
supabase/
  └── migrations/
      └── 20261211_attribution_engine.sql           # Bayesian counter columns, weight_change_log constraint update, atomic apply_bayesian_weight_delta RPC, webhook_receipts (workspace_id, idempotency_key) PK + RLS
types/
  └── attribution.ts                                # Complete typed contracts: AttributionEventType, WeightCounters, WeightBadge, KeywordWeightRecord, ChannelWeightRecord, WeightChangeEntry, PrecisionSnapshot, CoachingInsight, ExecutionFailureAlert, AttributionEventInput, AttributionSnapshot
lib/
  ├── validations/
  │   └── attribution.ts                            # Zod v4 schemas: attributionEventSchema, webhookOutcomeSchema, toggleWeightPinSchema, resetWeightSchema
  ├── attribution/
  │   └── bayesian-tuner.ts                         # Pure Damped Bayesian engine (alpha_0 seeded prior, INR currency normalization, clamp [0.25, 2.50], classifyWeightBadge, precision calculation)
  └── actions/
      ├── attribution.ts                            # Server actions: applyAttributionEventInternal, getAttributionSnapshot, recordAttributionOutcome, toggleWeightPin, resetAttributeWeight
      ├── setup.ts                                  # Modify: add ignoreDuplicates: true on keyword_weights upsert
      ├── deals.ts                                  # Modify: connect markInvoicePaid & logDealLossAndResuscitate cleanly without breaking mocked tests (zero keyword_weights upsert on execution_failure)
      └── threads.ts                                # Modify: sync stage/matched_keywords & dismissThread Bayesian updates cleanly (preserving outdated 0-upsert invariant) + getRankedThreads
app/
  ├── layout.tsx                                    # Modify: WinThread metadata, class="dark", <Suspense><AppShellNav /></Suspense>
  ├── globals.css                                   # Modify: @custom-variant dark + Geist fonts + neutral-950 baseline
  ├── page.tsx                                      # Modify: 5-Stage WinThread Revenue OS Command Hub replacing blind /setup redirect
  ├── api/webhooks/outcome/route.ts                 # Hardened HMAC-SHA256 (${ts}.${rawBody}) + 300s skew check + atomic webhook_receipts idempotency
  ├── setup/page.tsx                                # Modify: unify max-w-6xl dark cockpit shell
  ├── threads/page.tsx                              # Modify: unify max-w-6xl dark cockpit, live Bayesian weight badges on ThreadCard, fix [threads] effect loop
  ├── outreach/page.tsx                             # Modify: deterministic ISO dates (cacheComponents safe) + max-w-6xl container
  ├── deals/page.tsx                                # Modify: max-w-6xl container
  └── attribution/page.tsx                          # Interactive Learning Loop & Bayesian Weight Calibration Cockpit
components/
  ├── layout/
  │   └── AppShellNav.tsx                           # Persistent 5-stage ordered workflow header (usePathname only, hidden on /portal/*, print:hidden)
  ├── setup/
  │   ├── SetupWizardForm.tsx                       # Modify: dark cockpit styling preserving all labels/placeholders
  │   ├── TagInput.tsx                              # Modify: dark cockpit styling preserving Add/Enter behavior
  │   └── NegativeKeywordPreview.tsx                # Modify: dark cockpit styling
  ├── threads/
  │   ├── FeedToolbar.tsx                           # Modify: dark cockpit styling + optional link to /outreach
  │   └── ThreadCard.tsx                            # Modify: dark cockpit styling + optional weightBadge (`1.45x High Win Rate` / `0.70x Penalized Keyword`)
  └── attribution/
      └── AttributionDashboard.tsx                  # Precision@10 telemetry, Channel ROI Matrix, Keyword Weight Tuner (Pin/Reset/Simulate), Execution Failure Alerts & Audit Stream
tests/
  ├── unit/
  │   ├── db-schema-constraints.test.ts             # Modify: verify 20261211_attribution_engine.sql
  │   ├── bayesian-tuner.test.ts                    # Pure math tests: seeded prior directionality, USD->INR normalization, execution_failure 0-penalty, clamp [0.25, 2.50], badges
  │   ├── attribution-actions.test.ts               # Auth/verifyWorkspaceAccess, pin locks, reset zeroing, weight_change_log inserts
  │   └── webhook-outcome-route.test.ts             # Fail-closed 503, rawBody+timestamp HMAC verify, 300s skew, 409 payload mismatch, 200 duplicate receipt
  └── integration/
      └── attribution-flow.test.ts                  # Closed-loop simulation + ThreadCard badge + AppShellNav 5-stage visibility + /portal exclusion
```

---

## Tasks

### Task 0: Bayesian Engine Migration & Setup Weight Preservation

**Files:**
- Create: `supabase/migrations/20261211_attribution_engine.sql`
- Modify: `lib/actions/setup.ts` (`ignoreDuplicates: true` on `keyword_weights` upsert)
- Modify: `tests/unit/db-schema-constraints.test.ts`

- [ ] **Step 1: Write `supabase/migrations/20261211_attribution_engine.sql`**
  - Add `positive_evidence NUMERIC(10,4) NOT NULL DEFAULT 0`, `fit_failure_count NUMERIC(10,4) NOT NULL DEFAULT 0`, `execution_fail_count INTEGER NOT NULL DEFAULT 0`, `pinned BOOLEAN NOT NULL DEFAULT FALSE`, `last_event_at TIMESTAMPTZ` to `keyword_weights` and `weights`.
  - Expand `weight_change_log.outcome_type` check constraint cleanly (`'won'`, `'lead_fit_failure'`, `'execution_failure'`, `'signal.rejected'`, `'outreach.replied'`, `'call.completed'`, `'invoice.paid'`, `'deal.won'`, `'deal.lost'`, `'manual_reset'`, `'pin_toggle'`) and set `outcome_count INTEGER NOT NULL DEFAULT 1`.
  - Create `webhook_receipts` with composite `PRIMARY KEY (workspace_id, idempotency_key)`, `status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed'))`, `payload_hash CHAR(64) NOT NULL`, `response_json JSONB NOT NULL DEFAULT '{}'`, `created_at TIMESTAMPTZ DEFAULT NOW()`; enable RLS with read-only `FOR SELECT TO authenticated` policy (zero write policies -> service-role only writes!).
  - Create atomic RPC `apply_bayesian_weight_delta` handling `keyword_weights` and `weights` safely respecting `pinned`.
- [ ] **Step 2: Patch `lib/actions/setup.ts` line 93 (`ignoreDuplicates: true`) & `tests/unit/db-schema-constraints.test.ts`, run Vitest, commit Task 0**

---

### Task 1: Attribution Contracts, Zod v4 Validation & Pure Bayesian Tuner Engine

**Files:**
- Create: `types/attribution.ts`
- Create: `lib/validations/attribution.ts`
- Create: `lib/attribution/bayesian-tuner.ts`
- Test: `tests/unit/bayesian-tuner.test.ts`

- [ ] **Step 1: Write `types/attribution.ts` and `lib/validations/attribution.ts` with exact exported interfaces and schemas**
- [ ] **Step 2: Write failing tests in `tests/unit/bayesian-tuner.test.ts` (RED)**
  - Seeded priors (`initialWeight: 1.00 -> 1.00`, `reddit 1.20 -> +reply increases strictly > 1.20`, `bluesky 0.90 -> +fit_failure decreases strictly < 0.90`).
  - INR vs USD currency normalization (`$1,000 USD` yields comparable boost to `₹85,000 INR`).
  - Zero/negative guard (`amountCents === 0` gives fixed `+0.50`; negative rejected).
  - `execution_failure` applies **zero penalty** and increments `executionFailCount`.
  - 50 wins clamped `<= 2.50`; 50 fit failures clamped `>= 0.25`.
  - `pinned: true` locks `currentWeight`.
  - `classifyWeightBadge` returns `'1.45x High Win Rate'` (`boosted`), `'0.70x Penalized Keyword'` (`penalized`), or `null`.
- [ ] **Step 3: Implement `lib/attribution/bayesian-tuner.ts`, verify GREEN + `tsc`, commit Task 1**

---

### Task 2: Attribution Server Actions & Fail-Closed HMAC Webhook

**Files:**
- Create: `lib/actions/attribution.ts`
- Create: `app/api/webhooks/outcome/route.ts`
- Test: `tests/unit/attribution-actions.test.ts`
- Test: `tests/unit/webhook-outcome-route.test.ts`

- [ ] **Step 1: Write failing tests (`attribution-actions.test.ts` + `webhook-outcome-route.test.ts`)**
  - Actions: `verifyWorkspaceAccess`, `getAttributionSnapshot`, `recordAttributionOutcome`, `toggleWeightPin`, `resetAttributeWeight` (zeroes counters cleanly).
  - Webhook: fail-closed `503` when secret unset/short, `401` on bad/missing `sha256=` signature or `> 300s` timestamp skew or non-numeric timestamp, `400` on missing `X-Idempotency-Key`, `409` on idempotency key reused with different payload hash, `200` returning cached receipt on duplicate replay without double-updating weights!
- [ ] **Step 2: Implement `lib/actions/attribution.ts` and `app/api/webhooks/outcome/route.ts`, verify GREEN + `tsc`, commit Task 2**

---

### Task 3: Wire Bayesian Learning into `/threads` & `/deals` Without Breaking Existing Mocks

**Files:**
- Modify: `lib/actions/deals.ts` (wire `markInvoicePaid` & `logDealLossAndResuscitate` cleanly via optional guarded attribution logging; **zero `keyword_weights` upsert on `execution_failure`**!)
- Modify: `lib/actions/threads.ts` (`getRankedThreads`, sync `stage` & `matched_keywords`, apply Bayesian penalty ONLY on `wrong_person`/`no_budget`, preserving zero upserts on `'outdated'`)
- Modify: `components/threads/ThreadCard.tsx` (render optional `weightBadge?: WeightBadge | null` badge cleanly, preserving all existing accessible button labels & dark cockpit styling)

- [ ] **Step 1: Update `lib/actions/deals.ts`, `lib/actions/threads.ts`, and `components/threads/ThreadCard.tsx`**
- [ ] **Step 2: Run ALL existing unit tests (`threads-actions`, `thread-card`, `deals-actions`, `deals-flow`) to confirm zero regressions, commit Task 3**

---

### Task 4: Unified 5-Stage Dark Cockpit Shell (`/`, `/setup`, `/threads`, `/outreach`, `/deals`, `/attribution`)

**Files:**
- Create: `components/layout/AppShellNav.tsx`
- Modify: `app/globals.css`, `app/layout.tsx`, `app/page.tsx`
- Modify: `app/setup/page.tsx`, `components/setup/SetupWizardForm.tsx`, `components/setup/TagInput.tsx`, `components/setup/NegativeKeywordPreview.tsx`
- Modify: `app/threads/page.tsx`, `components/threads/FeedToolbar.tsx`
- Modify: `app/outreach/page.tsx`, `app/deals/page.tsx`

- [ ] **Step 1: Write `AppShellNav.tsx` (using ONLY safe `usePathname()` + `<Link>`, hiding on `/portal/*`, `print:hidden`), wrap in `<Suspense fallback={null}>` inside `app/layout.tsx`, update `app/globals.css` (`@custom-variant dark` + Geist Sans/Mono)**
- [ ] **Step 2: Replace cold redirect in `app/page.tsx` with ordered 5-Stage Revenue OS Command Hub**
- [ ] **Step 3: Harmonize `/setup` & `/threads` to dark-cockpit `neutral-950/900` `max-w-6xl` containers (fixing `app/outreach/page.tsx` static ISO dates & `app/threads/page.tsx` `?quote=1` effect dependency bug)**
- [ ] **Step 4: Run ALL UI unit/integration tests (`setup-page`, `tag-input`, `threads-page`, `thread-card`, `feed-toolbar`, `call-script-drawer`, `deal-board`, `quote-portal`), commit Task 4**

---

### Task 5: Attribution Cockpit UI (`/attribution`), Closed-Loop Integration Test & Live Deployment Gate

**Files:**
- Create: `components/attribution/AttributionDashboard.tsx`
- Create: `app/attribution/page.tsx`
- Create: `tests/integration/attribution-flow.test.ts`
- Modify: `docs/PROJECT-STATE.md` (note Decision D5 amended: `/attribution` shipped in V1)

- [ ] **Step 1: Write failing integration test (`tests/integration/attribution-flow.test.ts`) checking Dashboard rendering, interactive Outcome Simulator, `ThreadCard` badge integration, and `AppShellNav` visibility/exclusion**
- [ ] **Step 2: Run test (RED) -> implement `AttributionDashboard.tsx` and `app/attribution/page.tsx` -> run test (GREEN)**
- [ ] **Step 3: Full Verification Gate (`tsc` + `eslint --max-warnings=0` on all Feature 04/05 & Shell files + full `npm test -- --run` + `npm run build`)**
- [ ] **Step 4: Commit, Push to `origin/main`, verify ALL 7 live Vercel routes (`/`, `/setup`, `/threads`, `/outreach`, `/deals`, `/attribution`, `/portal/quote/sample-quote-1`) return HTTP 200 with zero Next.js error markers (`hasNextErr=False`), update `C:\Users\kavur\Brain\wiki/`, and run `wiki-lint.js`.**
