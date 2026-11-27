# Yanks TCG UI Revamp Plan

Status: phases 1, 2, 3 (partial), 4 (badges), 5 and 6 (sheet side) implemented on branch `ccr-e8a97846-8ai3s1`; box breaks, leaderboard and desktop polish still to do. Colour decision: gold stays primary (see below), cyan is a secondary accent, orange-red = urgency, red = live.
Target: the mockups (dark navy + cyan, bottom tab bar, claim card, live auction card, cart sheet), adapted to what the app actually does.

## 1. What exists today

- Vite + React + TS + Tailwind + shadcn/ui + Supabase (realtime + RPCs) + React Router, hosted on Vercel (SPA rewrite).
- Routes: `/` hub, `/singles /slabs /sealed /accessories`, `/breaks`, `/breaks/:id`, `/bidding`, `/leaderboard`, `/admin`.
- Theme: dark, **gold primary**, blue secondary, pink accent, green success (`src/index.css` HSL tokens). The 32 `gradient-gold` uses (21 files) and ~39 files using `primary` all assume gold.
- Navigation: **no persistent nav.** The hub header has three small pill links (Box Breaks / Bidding / Leaderboard) and every sub-page has its own "Back" pill. The cart is a fixed bottom bar (`CheckoutSheet`), which would collide with a bottom tab bar.
- Checkout is **WhatsApp-based** (claims held for `CLAIM_DURATION_MINUTES`, message sent to seller); there is no payment gateway.
- Auctions: `AuctionCard` already has live/scheduled/ended, "You're winning", Buy Now, custom bid. It is a flat card list with no featured/hero treatment. `place_bid` is a Supabase RPC; the bid increment is `item.bid_increment`.

## 2. Design decisions (please confirm / veto)

| # | Decision | Why |
|---|----------|-----|
| D1 | Move the primary colour from gold to **cyan**, as in the mockups. | Matches the mockups. Done by changing the token, so 39 files follow automatically. |
| D2 | **Keep gold and holo only for slab tier rings** (`top_grade` / `low_pop`). | They carry meaning today. They stand out more once the rest of the UI is not gold. |
| D3 | Add semantic tokens: `--live` (red), `--warning` (amber, for timers/urgency), keep `--success` (green) and add `--price`/neutral emphasis. Cyan stays reserved for the **one primary action per screen**. | Fixes the "cyan on everything" hierarchy problem. |
| D4 | Add a **bottom tab bar**: Home · Shop · Auctions · Breaks · Profile. The cart moves to a header icon with a badge plus a floating "View cart" bar only when it is non-empty. | Replaces the pill links and per-page Back buttons. Avoids the cart/tab-bar collision. |
| D5 | Dedicated **Auctions** tab, so "Claimer" is never highlighted while on an auction. | Fixes the nav mismatch from the mockups. |
| D6 | Keep the WhatsApp checkout flow; restyle it as the bottom sheet from the mockup. Drop Razorpay/UPI/GST lines. | The mockup payment bits are fiction. |
| D7 | Font: keep the system/current stack at first. Optionally add one display face later. | Avoids a font-loading regression on slow phones. |

## 3. Phases

Each phase ends in a working, buildable app so it can be reviewed on a phone.

**Phase 0: Safety net (small)**
- Work on branch `ccr-e8a97846-8ai3s1` only. Never touch `main`.
- Run `npm run build` and `npm run lint` before and after each phase.
- Capture "before" screenshots (Playwright, 390x844) of hub, a category page, bidding, cart sheet.

**Phase 1: Design tokens**
- `src/index.css`: new cyan primary, `--live`, `--warning`, refined surfaces and borders, a `gradient-primary` utility (keep `gradient-gold` as an alias for the tier rings).
- Raise contrast of `--muted-foreground` (currently 65% lightness) and add minimum 44px tap targets for icon buttons.
- Replace the page-wide glow borders with a subtle border and use glow only for the primary CTA and live states.
- Tone down the body background pattern so cards stand out.

**Phase 2: Shell and navigation**
- New `AppShell` / `BottomNav` / `AppHeader` components in `src/components/`. Wrap routes in `App.tsx` (hide the shell on `/admin`).
- Header: logo, back arrow (only on detail pages), search, cart icon with badge.
- Remove the per-page hero blocks' Back pills. Pages get a compact title row instead of a 200px gradient hero.
- Respect `env(safe-area-inset-*)` (iPhone PWA is a real use case: `apple-mobile-web-app-capable` is set).

**Phase 3: Home hub (`Index.tsx`)**
- Compact hero: live status (sale live / countdown), one "Live now" strip that links to the live break or auction if any is running.
- Category cards as a 2x2 grid, with the stock count in a neutral chip. Remove the duplicated Box Breaks and Bidding tiles' special styling.
- Keep PromoBar, PwaInstallBanner and NameGate logic untouched.

**Phase 4: Product tiles and claim flow (`CardTile.tsx`, `CategoryGrid`)**
- Restyle the tile: image first, grade/pop badge row, price block, one primary "Claim" button, with the claim timer in amber.
- Remove duplicated labels (grade/type repeated in chips and title).
- Keep every existing behaviour: lazy video (egress fix), IntersectionObserver, share, pre-order text, quantity picker, tier rings.
- Optional: a detail view (sheet) for a listing, reusing `MediaCarouselDialog`. Only if you want the mockup's full-page detail; otherwise tiles stay as the primary surface.

**Phase 5: Auctions (`Bidding.tsx`, `AuctionCard.tsx`)**
- Featured "live now" card on top (largest live auction), then a compact list. Reuse the existing data and RPCs; no schema change.
- Explicit states, all from existing fields (`current_bid_session_id`, `bid_count`, status):
  - winning: green banner, bid button becomes "Raise bid" (still allowed) or disabled according to your preference;
  - outbid: amber toast plus card highlight (needs a small "previous high bidder was me" check on the realtime update, client-side only);
  - last-seconds timer turns amber/red;
  - ended: won / unsold / bought now.
- Increment chips (+1x, +2x, +5x, +10x of `bid_increment`) with a selected state, and the button label shows the exact amount.
- Add a short "How bidding works" line (extension rules, only if the server really extends; otherwise say nothing).

**Phase 6: Cart sheet (`CheckoutSheet.tsx`, `BreakCheckoutSheet.tsx`)**
- Convert from a right-side sheet to a bottom sheet on mobile (keep right-side on desktop).
- Per-line status labels (claimed / auction win / pre-order), amber hold timer, clearer "Remove", larger tap targets. Shipping line and total stay as they are.
- Keep the WhatsApp message building logic byte-for-byte.

**Phase 7: Box breaks, leaderboard, polish**
- `BoxBreaks`, `LiveBreak`, `LiveChat` (chat gets the "live" red indicator), `Leaderboard` restyled on the new tokens.
- Skeleton/empty states, dark-mode contrast pass, reduced-motion support for the pulse animations.

**Phase 8: Desktop/tablet**
- `md:` and `lg:` layouts: a left rail instead of the bottom tabs, a 3 to 4 column grid, and the live-break video plus chat side by side.

**Out of scope (unless you say otherwise)**: admin panel (`/admin`, 1.4k lines), Supabase schema/RPCs, new payment methods, auth changes.

## 4. Risks

- The colour swap touches ~39 files via tokens. Places that hard-code gold (`from-primary to-accent` gradients, `shadow-glow`) will need a visual pass.
- The bottom tab bar adds ~64px of fixed UI. The cart bar and every page's `pb-16` need rechecking so nothing is hidden behind them.
- Realtime and egress optimisations (debounced counts, lazy video, `preload="none"`) must not regress. I will not touch the data-fetching code.
- Outbid detection is client-side and only works while the tab is open (push notifications already exist via `PushOptIn`).

## 5. Rollout and phone testing (nothing deploys until you say so)

- All work stays on the feature branch. I will **not** push, open a PR, merge or run any Vercel deploy until you ask.
- To test on your phone you need a URL. Options, your pick:
  1. **Vercel preview deployment** of the branch (a separate URL, production untouched). Needs me to push the branch; if the repo is connected to Vercel this may auto-build a preview.
  2. Local build served from this container: not reachable from your phone.
  3. You pull the branch and run `npm run dev -- --host` on your own machine.
- Production only moves when you merge or promote it yourself.

## 6. Open questions

1. Confirm D1: cyan replaces gold as primary?
2. Should a bidder who is already highest be able to raise their own bid, or should the button be disabled?
3. Which phone-testing option do you prefer (preview deployment vs. running locally)?
4. Do you want the full-page listing detail from screenshot 1, or keep the tile-and-sheet model?
