# Paid quests — sandbox testing checklist

Paid quests are bought through RevenueCat (`react-native-purchases`).
Flow: `services/iap/questPurchases.ts` → backend `POST /api/purchases`
→ store payment sheet → `POST /api/purchases/verify` (the RevenueCat webhook
unlocks the quest too if the app dies before verify).

Every quest period + price is one **consumable** product named
`quest_unlock_<daily|weekly|monthly>_<price>`: a ₹499 WEEKLY quest →
`quest_unlock_weekly_499`, a ₹1199 MONTHLY quest → `quest_unlock_monthly_1199`.
Each period/price combination on UAT needs its own product.

## Already done (code)

- App: checkout → purchase → verify with retry, cancel / pending / product
  missing errors, "(test purchase)" toast, busy state on the buy sheet.
- Backend: `/purchases`, `/purchases/verify`, `/purchases/revenuecat-webhook`,
  sandbox gate (`IAP_ALLOW_SANDBOX`), per-environment RevenueCat user ids
  (`REVENUECAT_APP_USER_PREFIX`), refunds (CANCELLATION) revoke access, one
  payment can only unlock one purchase.
- `eas.json` profile `play-internal`: an Android App Bundle on the UAT API for
  the Play **internal testing** track (Play Billing doesn't sell to a
  sideloaded `preview` APK).

## Level 0 — RevenueCat Test Store (dev client, no store setup)

1. `.env`: `EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY=test_…` (already set locally).
2. RevenueCat → Test Store → add a product per local paid quest, e.g.
   `quest_unlock_weekly_499`, `quest_unlock_monthly_1199`.
3. Backend `.env`: `REVENUECAT_SECRET_API_KEY`, `IAP_ALLOW_SANDBOX=true`,
   `REVENUECAT_APP_USER_PREFIX=local_`.
4. Dev build (`npx expo run:android|ios`). The Test Store key is used only in
   `__DEV__`, because the SDK crashes release builds that use it.

## Level 1 — real store sandbox (UAT builds)

### RevenueCat
- [ ] Add the App Store app (bundle `com.hunterx.mobile`) with an In-App
      Purchase key (.p8) from App Store Connect.
- [ ] Add the Play Store app (`com.hunterx.mobile`) with a Google Cloud
      service-account JSON that has Play Console financial access.
- [ ] Import / create the `quest_unlock_<period>_<price>` products for both stores.
- [ ] Webhook: URL `https://api-uat.hunterx.co.in/api/purchases/revenuecat-webhook`,
      Authorization header = UAT's `REVENUECAT_WEBHOOK_AUTH`.

### EAS (environment `preview`): missing today
- [ ] `EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_…`
- [ ] `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY=goog_…`

  `eas env:create --environment preview --name EXPO_PUBLIC_REVENUECAT_IOS_KEY --value appl_… --visibility plaintext`

### UAT backend env
- [ ] `REVENUECAT_SECRET_API_KEY=sk_…`
- [ ] `REVENUECAT_WEBHOOK_AUTH=<long random string>`
- [ ] `IAP_ALLOW_SANDBOX=true`
- [ ] `REVENUECAT_APP_USER_PREFIX=uat_` (never change once purchases exist)
- [ ] `IAP_PRODUCT_PREFIX=quest_unlock_`
- Production: leave `IAP_ALLOW_SANDBOX` unset and the prefix EMPTY.

### iOS (App Store Connect)
- [ ] Paid Apps agreement + banking/tax active (products don't load without it).
- [ ] Consumable IAP per product (e.g. `quest_unlock_monthly_1199`, ₹1199), status "Ready to Submit"
      with a review screenshot.
- [ ] Sandbox tester: Users and Access → Sandbox → Test Accounts.
- [ ] Build: `eas build -p ios --profile testflight --auto-submit`. TestFlight
      purchases are free sandbox purchases. On the device, sign in to the
      sandbox account under Settings → App Store → Sandbox Account.

### Android (Play Console)
- [ ] Merchant/payments profile linked.
- [ ] Upload one build to **Internal testing** first; Play lists in-app
      products only for apps that already have a build with the BILLING
      permission (the SDK adds it).
- [ ] In-app product per product id (e.g. `quest_unlock_monthly_1199`, ₹1199), active.
- [ ] Settings → License testing: add the tester Gmail accounts (they get
      "Test card, always approves / declines / slow").
- [ ] Testers join the internal track and install **from Play**.
- [ ] Build: `eas build -p android --profile play-internal`, then upload the
      .aab to Internal testing (or `eas submit -p android` once a Play
      service-account key is added to `submit`).

## Test cases
- [ ] Buy → quest unlocks, toast says "(test purchase)".
- [ ] Cancel the store sheet → nothing changes, can buy again.
- [ ] Android "slow test card" → "Payment Pending", unlocks after it clears
      (webhook).
- [ ] Kill the app right after paying → quest unlocks via webhook on refresh.
- [ ] Declined card → "Purchase Failed", no unlock.
- [ ] Refund from RevenueCat dashboard → access removed.
- [ ] Log out, log in as another user, buy → bought on the new user
      (RevenueCat `logIn`), not the old one.
