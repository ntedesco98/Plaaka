# ADR 0002 — Payments and App Store / Google Play policy (USA + Canada)

- **Status:** **Accepted: hybrid model** (owner decision, 2026-11-27). Supersedes the earlier "store billing only" proposal below.
- **Date:** 2026-11-27
- **Research caveat:** This reflects public reporting as of November 2026. Several points are still in litigation and the sources conflict. Every item marked ⚠️ must be re-checked against Apple's App Review Guidelines, Apple's StoreKit External Purchase docs, and Google's Play Console Help before Phase 4 ships.

## Accepted decision: hybrid (web pre-purchase first, in-app fallback)

1. **Default path, on the web (Stripe).** During show registration on the website, the user **buys a Show Pass that is charged only on verified entry**. They save a card (SetupIntent) and explicitly agree to that deferred charge. The decision to buy happens on the web. When the app later verifies the user inside the zone, the **backend** charges the saved card off-session (PaymentIntent, `off_session: true`). The app only *redeems* a pass already bought on the web (Apple 3.1.3(b) multiplatform; Google allows consuming content bought elsewhere). Card holds expire in about 7 days, so we save the card and charge on arrival rather than place a hold.
2. **Fallback, in the app (store billing).** Only for a user who is **verified in the zone and has no web pass** (or whose saved card failed): an "Unlock show" consumable bought through Apple IAP or Google Play Billing. This also satisfies 3.1.3(b)'s "also available as in-app purchase" wording, which lowers review risk.
3. **US storefronts only:** next to the in-app option, the app may also show "Buy on plaaka.com". This is legal on the Apple US storefront (0% fee today, possibly 15% or 5% after the remand) and in Google's US external-links program (a service fee applies). **The Canadian app never mentions or links to web purchase.**
4. **The app never shows a price for the web pass and never has a web-purchase call-to-action** outside the US storefronts. It shows "Pass ready, charged when you check in" or "No pass for this show".
5. **Failed web charge:** access stays locked. The app shows the in-app fallback, plus (US only) a link to update the card on the web.
6. **Exactly once per (user, show)** across *both* paths: one `show_passes` row with a unique `(user_id, show_id)`, whatever its source (`stripe` | `apple` | `google`). A store purchase is blocked if a web pass was already charged, and the reverse.
7. **Tax:** Stripe Tax on the web path. The stores handle tax on the fallback path.

The research and analysis below is kept for context.

## What we're selling

A one-time **Show Pass** that unlocks in-app features (search other attendees' inventories, send messages) for one show. It is consumed **inside the app**. It is not a physical good or a real-world service: the show's own admission ticket is separate. So both stores almost certainly treat it as **digital content**, which by default requires their in-app billing (Apple guideline 3.1.1, Google Play Payments policy).

## Key finding: in production, every charge happens inside a mobile app

Check-in, and therefore the charge, only happens in the native apps (§2, §8). So the "save a card on the web, charge it off-session at entry" flow in §8 can only be used where a store allows non-store payment for digital goods. On the web, a saved Stripe card would never be charged unless the mobile store rules allow it.

## Policy landscape (November 2026)

### Apple App Store

| Storefront | What's allowed for digital goods | Notes |
|---|---|---|
| **US** | IAP, **plus** buttons and links to an external web checkout. No entitlement needed since the May 2025 *Epic v. Apple* contempt order. | In Dec 2025 the Ninth Circuit largely upheld the order, but allowed Apple to (a) require parity in size, form and placement between IAP and external links and (b) charge *some* commission on link-outs. That figure is being set on remand. Apple proposed 15% (5% for Small Business Program members) in Aug 2026. Epic is contesting any figure above zero. Apple has also petitioned the Supreme Court. ⚠️ The link-out fee could change at any time. |
| **Canada** | IAP only. External purchase links aren't offered for Canadian apps. ⚠️ No Canada-specific entitlement found. | This matches the build prompt's note. |

In-app, **native** non-IAP payment processing (for example a Stripe payment sheet or charging a saved card from inside the app) for digital goods isn't allowed on either storefront. The US change covers *links out* to the web, not alternative in-app processors.

### Google Play

| Market | What's allowed | Notes |
|---|---|---|
| **US** | Play Billing, **alternative billing**, and **external content links**, under the *Epic v. Google* injunction. New fee model from June 30, 2026: a service fee (10% on the first $1M per year, higher above that), plus a separate 5% billing fee only when Play Billing is used. ⚠️ Reports conflict on whether the Epic and Google settlement was withdrawn and on external-link deadlines (Dec 1, 2026 vs Feb 1, 2027). Check Play Console Help. | |
| **Canada** | Play Billing. ⚠️ We could not confirm whether Canada is in the user-choice billing market list. Check the Play Console "billing choice" table. | |

### Tax

- **IAP and Play Billing:** Apple and Google are merchant of record and collect US sales tax and Canadian GST/HST/QST. No Stripe Tax needed on those sales.
- **Stripe (web and US link-outs):** we're merchant of record. Use **Stripe Tax** with registrations for the US states and Canadian provinces where we meet thresholds. Email receipts through Stripe.

## Decision (proposed)

1. **A `PaymentProvider` abstraction on the server** with three implementations: `stripe`, `apple_iap`, `google_play`. The server picks the provider from `(client platform, storefront country)` using a **policy matrix in config**, not code, so policy changes are a config change plus an app review, not a rewrite.
2. **Launch matrix (lowest review risk):**

   | Client | US storefront | CA storefront |
   |---|---|---|
   | iOS | Apple IAP consumable "Show Pass" | Apple IAP consumable "Show Pass" |
   | Android | Google Play Billing consumable | Google Play Billing consumable |
   | Web | Not applicable: check-in is mobile-only | Not applicable |

   Later toggles, off at launch: iOS US external link to web checkout; Android US alternative billing or external links. Both use the Stripe customer and saved method from the web.
3. **Use RevenueCat** for store receipts. It validates App Store and Play receipts server-side, normalizes webhooks, and its SDK adds no secrets to the client: only the *public* SDK key ships, and all entitlement decisions are made by our API. Our API stays the source of truth.
4. **"Charge only on entry" with store billing:** the server issues a short-lived, single-use **entry token** after a verified in-zone check-in. The app shows **"Unlock show — $X"** only while that token is valid. The purchase is tied to `(user_id, show_id)` by passing our `entry_token` as the transaction's `appAccountToken` (iOS) or obfuscated account and profile ids (Android), and the server grants access only after validating the receipt.
5. **Exactly once per (user, show):** a unique constraint on `show_passes(user_id, show_id)`. Receipt handling is idempotent on the store's transaction id. A second purchase attempt for an already-unlocked show is blocked in the UI. If one slips through (a race, or a restore), it is auto-refunded through the store or provider API, and that is audit-logged.
6. **Prices live in `config/business.json`.** IAP prices are set per storefront in App Store Connect and Play Console, and the server reads the product id from config.

## Conflicts with the build prompt (need a decision)

| Prompt says | Reality | Proposal |
|---|---|---|
| Save a payment method on the web at registration and charge off-session at first verified entry (§8) | Check-in only happens in the apps. Neither store lets the app trigger that charge natively for digital goods. | Keep "save card on web" only for a future US link-out path. At launch, Stripe isn't used for show passes. |
| Currency is set by the show's country (§8) | IAP prices follow the **user's storefront**, not the show. A Canadian Apple ID at a US show pays in CAD at that storefront's price. | Two products, `show_pass_us` and `show_pass_ca`. The server picks the product by **show country**, and each is priced per storefront to match: `show_pass_us` ≈ USD 4.99 on the US store and its CAD equivalent on the CA store, and vice versa. The display currency will still be the storefront's. |
| Users who never enter are never charged | ✅ Compatible: purchase only happens after verified entry. | — |

## Questions for the owner (resolved 2026-11-27: hybrid accepted; RevenueCat and small business programs still to confirm in Phase 4)

1. Approve the launch matrix: **store billing only on mobile**, with US link-outs as later toggles?
2. Approve the two-product approach for the show-country versus storefront currency mismatch?
3. OK to use **RevenueCat**? It's free up to a revenue threshold, then a percentage of tracked revenue.
4. Should we enroll in Apple's and Google's **small business programs** (15% instead of 30% under $1M per year)? This should be a yes.

## Implementation notes (Phase 4, 2026-11-28)

- **Web pre-purchase:** Stripe SetupIntent (Payment Element) plus a versioned consent checkbox. On the first verified check-in, the server charges the saved card off-session, once. A declined card becomes `payment_required` with `failureCode`, and the user can then add another card or use the store fallback.
- **Store fallback:** a `StoreVerifier` interface. The only implementation in this build is `UnconfiguredStoreVerifier`, which refuses every receipt, so the app shows "Unlock show" disabled. Wiring RevenueCat (or direct App Store Server API / Play Developer API) needs your decision and store accounts.
- **US link-out:** `payment_required.webPurchaseUrl` is set only when the request's storefront is listed in `config/business.json` → `webCheckout.storefronts` (default `["US"]`).

### "Buy on plaaka.com" from the app (owner request, 2026-11-28)

The owner asked to steer app users to buy passes on the website. Flow:
1. After registering, the app asks "Get your show pass now?". Registered users without a saved card also see a "Buy your pass on plaaka.com" card on the show screen, and the "Unlock this show" card offers the same button.
2. The app requests a **one-time handoff code**: `POST /auth/web-handoff`. It requires an app (bearer) session. The code lasts 120 s, is single use, and is stored hashed. The allowed target is only `/passes/checkout?shows=…`.
3. The app opens `https://plaaka.com/handoff#code=…` in a **native browser sheet**: `openAuthSessionAsync` with an ephemeral session, which is ASWebAuthenticationSession on iOS and Custom Tabs on Android. The code is in the URL fragment, so it never reaches a server log. The page removes it from the address bar and exchanges it, with an Origin check, for a web session cookie.
4. On `/passes/checkout`, the user picks **one or more shows** and saves a card once with Stripe (one SetupIntent covering up to 10 shows). Each show is charged separately, only at its own first verified entry. Shows not yet registered are registered for free.
5. "Return to the Plaaka app" (`plaaka://shows/<id>`) closes the sheet, and the app refreshes the registration.

**Store-policy limits that still apply:**
- **Canada:** Apple and Google don't permit steering to web purchase of digital content in Canadian storefronts. So `webCheckout.storefronts` is `["US"]`, and the Canadian app shows no prompt (tested). Adding `"CA"` is a one-line config change, but it risks rejection or removal. Don't do it without legal advice.
- **Storefront detection is provisional.** The app currently uses the device region (`expo-localization`). Before submission, read the real storefront from the billing library: StoreKit `Storefront.current` on iOS, Play Billing `getBillingConfig` on Android, or RevenueCat.
- **iOS US:** since the May 2025 guideline change, US-storefront apps may include buttons and links to web purchase. Google Play US external links came under the Epic v. Google remedies. Re-check both rules at submission time, because they keep changing.
- **Duplicates:** a store purchase for an already-paid show returns `already_paid`, and `duplicate_purchase_refund_needed` is audit-logged. Automatic refund via the store API comes with the verifier.

## Sources

- [Apple 10-Q (FY2026, Jun 27 2026), legal proceedings](https://www.sec.gov/Archives/edgar/data/0000320193/000032019326000020/aapl-20260627.htm)
- [Fenwick: Ninth Circuit largely upholds ruling in Epic v. Apple](https://www.fenwick.com/insights/publications/ninth-circuit-largely-upholds-ruling-in-epic-v-apple)
- [AppleInsider: Apple's latest commission rates for external purchases (Aug 2026)](https://appleinsider.com/articles/26/08/13/apples-latest-commission-rates-for-external-app-store-purchases-havent-satisfied-epic)
- [Oyez: Apple Inc. v. Epic Games (cert petition)](https://www.oyez.org/cases/2026/25-1311)
- [Android Developers Blog: Play expanded billing (Jun 2026)](https://android-developers.googleblog.com/2026/06/play-expanded-billing.html?m=1)
- [Google Play Console Help: billing choice programs](https://support.google.com/googleplay/android-developer/answer/13821247?hl=en)
- [Neon Pay: Google Play's new US billing and linking policies](https://www.neonpay.com/blog/google-plays-new-u.s.-billing-linking-policies-what-game-developers-need-to-know)
- [RefundHalt: Google Play US alternative billing fees (Oct 2026)](https://refundhalt.com/blog/google-play-us-alternative-billing-refunds)
- [AppStoreReview: External payment links for digital purchases in 2026](https://appstorereview.app/guides/app-store-external-payment-links-digital-purchases)
- [Stora: Adding external purchase links to your iOS app in 2026](https://stora.sh/blog/2026-05-16-apple-app-store-external-purchase-links-implementation-guide)
