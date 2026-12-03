# iOS app

The iOS app is the same Capacitor shell as the Android app (`mobile/`, one `capacitor.config.ts`): it loads the live
`https://sisma.io/app`, so web releases reach it without an App Store update, and adds native features through plugins.
The Xcode project is `mobile/ios` (bundle ID `io.sisma.app`, iOS 15 or later, Swift Package Manager; no CocoaPods).

The website tells the two apps apart with `lib/native.ts` (`nativePlatform()`, `isAndroidApp()`, `isIosApp()`).
Google Play billing and Google's Android account picker run only in the Android app.

## Steps

| Step | What | Status |
| --- | --- | --- |
| 1 | Xcode project, icon and launch screen, permissions text, entitlements, universal links file, website split by platform | Done (this step) |
| 2 | Sign-in: native **Sign in with Apple**, email and password, and native **Google** | Code done; needs the setup below |
| 3 | Purchases: sisma+ through **App Store in-app purchase** | Code done; needs the setup below |
| 4 | Earthquake and tsunami **push alerts** (APNs) | Code done; needs the setup below |
| 5 | App Store listing, screenshots, privacy details, review | To do |

With the setup in each step done, the iOS app works as on the web, plus native sign-in, purchases and push alerts.

### Step 2 — sign-in

The iOS sign-in sheet offers **Continue with Apple**, then **Continue with Google** (once its iOS client exists), then
email and password. App Store Review Guideline 4.8 requires Sign in with Apple when an app offers Google sign-in. Apple
and Google sign in natively through `@capgo/capacitor-social-login` (`lib/oauth.ts`, `iosSignIn`): the plugin returns
an ID token (with the SHA-256 of a one-time nonce), and Supabase checks it with `signInWithIdToken`, as on Android.
The browser sign-in is never used in the iOS app, as it can't hand its result back. Apple shares the person's name only
the first time; the app saves it then (`full_name`, copied to the display name). A new Apple or Google account gets the
same "New sisma account" question as on the web.

**Sign in with Apple — setup (after the Apple Developer membership is approved):**

1. Xcode → App target → Signing & Capabilities: choose your paid team. The capability is already in
   `App/App.entitlements` (`com.apple.developer.applesignin`); automatic signing registers it for `io.sisma.app`.
2. Supabase → Authentication → Sign In / Providers → **Apple**: switch on, and put `io.sisma.app` in **Client IDs**.
   No secret key is needed for native sign-in. (If Sign in with Apple is later added to the website, its Services ID
   goes **first** in that list, then `io.sisma.app`.) Save.
3. Token revocation (App Store Review Guideline 5.1.1(v)): deleting an account that used Sign in with Apple revokes
   the app's Apple tokens (`lib/apple-signin.ts`). At sign-in the app sends Apple's one-time authorization code to
   `POST /api/auth/apple-token`; the server exchanges it for a refresh token (kept in `apple_tokens`, server-only) and
   revokes it on deletion. It needs a key with **Sign in with Apple** enabled: tick it on the APNs key from step 4 (one
   key can have both; then nothing else to set), or create a separate key and set `APPLE_SIWA_KEY_ID` and
   `APPLE_SIWA_PRIVATE_KEY` (Sensitive) in Vercel. When creating the key, Sign in with Apple asks for the primary App
   ID: `io.sisma.app`.
4. Run the app on an iPhone signed in to an Apple Account, tap **Continue with Apple**.

The Apple button appears only when Supabase reports the Apple provider on, so nothing changes in the app until step 2.

**Google in the iOS app — setup:**

1. Google Cloud → project **io-sisma-app** → APIs & Services → Credentials → **Create credentials → OAuth client ID →
   iOS**, bundle ID `io.sisma.app`. Copy its **client ID** and its **iOS URL scheme** (the client ID reversed,
   `com.googleusercontent.apps.…`).
2. Supabase → Authentication → Google → **Client IDs**: add the iOS client ID after the existing web client ID.
3. Vercel: `NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID` = the iOS client ID (Production), redeploy.
4. Xcode → App target → **Info → URL Types → +**: URL Schemes = the iOS URL scheme. Google's SDK stops the app if it
   is missing, so the website keeps Google hidden on iOS until step 3 is done; do step 4 in the same app release.

Send the client ID and I'll add the URL scheme to `Info.plist` in the repository.

**Testing on a Personal Team:** a free Personal Team can't use Sign in with Apple, push or associated domains. If you
removed those capabilities in Xcode to run the Simulator, restore them before pulling: in `sisma/mobile`,
`git checkout -- ios/App`, then `git pull`.

### Step 3 — purchases

Apple requires digital subscriptions sold in the app to use in-app purchase (Guideline 3.1.1); people pay through their
Apple Account (which can use their Apple Pay cards). On the website, Stripe Checkout already offers Apple Pay in Safari
(switched on in the Stripe account's payment methods); nothing to do there.

How it works (same shape as Google Play):

- `lib/app-store-client.ts` (in the app): StoreKit 2 through `@capgo/native-purchases`. The purchase carries the
  account's id (the Supabase user id, a UUID) as `appAccountToken`; Apple returns a signed transaction (JWS).
- `POST /api/app-store/verify`: checks the JWS (`lib/app-store.ts`, `verifyAppleJws`): ES256 signature, certificate
  chain up to **Apple Root CA - G3** (pinned SHA-256 fingerprint), Apple's marker extensions, validity dates; then the
  bundle ID, the product and the account, and records the plan (`billing_source = 'app_store'`,
  `app_store_original_transaction_id`, unique). No Apple API key is needed for this.
- `POST /api/app-store/notifications`: App Store Server Notifications V2 (renewals, expiry, auto-renew off, billing
  retry and grace period, refunds), verified the same way.
- The paywall (`lib/store-client.ts`) uses Google Play on Android and the App Store on iOS, with **Restore purchase**,
  Apple's renewal terms and links to the Terms and Privacy pages. Me → Subscription opens Apple's subscription sheet.
- Sandbox purchases (TestFlight, App Review) are accepted: Apple's reviewers buy with sandbox accounts.
- A subscription that ends in one store doesn't switch off a running one from another (Stripe, Play, App Store).

**Setup (after the Apple Developer membership is approved):**

1. App Store Connect → **Business**: accept the Paid Apps agreement and add banking and tax details (in-app purchases
   don't work until this is active).
2. App Store Connect → your app → **Subscriptions**: create a subscription group (e.g. "sisma+"), then an
   auto-renewable subscription with product ID **`sisma_yearly`**, duration 1 year, price US$6.99 (and other
   countries), display name and description in your languages, and a review screenshot of the paywall.
3. On that subscription → **Introductory Offers**: Free, 3 days, new subscribers (matches the 3-day trial elsewhere).
4. App Store Connect → your app → **App Information → App Store Server Notifications**: Version 2, Production and
   Sandbox URL `https://sisma.io/api/app-store/notifications`. Use "Request a Test Notification" to check: the Vercel log
   shows the request and the route answers `received`.
5. Test: App Store Connect → Users and Access → **Sandbox** → add a test account; on the iPhone, Settings → App Store →
   Sandbox Account; buy in a development build. Sandbox renews a yearly subscription about every hour.
6. App Review: submit the subscription with the first app version (it needs the review screenshot), and put the Terms
   of Use (`https://sisma.io/terms`) in the app description or as the EULA.

### Step 4 — push alerts

The iOS app gets the same earthquake and tsunami alerts as Android, sent by the server straight to Apple (APNs), not
through Firebase:

- The app registers with `@capacitor/push-notifications`, which on iOS returns the APNs device token (`AppDelegate.swift`
  hands it to the plugin). It is saved as kind `apns` (`/api/push/register`; `push_tokens.kind` allows `apns`).
- `lib/alerts/apns.ts` sends over HTTP/2 with token-based authentication (an ES256 JWT from the APNs key, renewed every
  50 minutes), topic `io.sisma.app`. Each token goes to production APNs first; a development build's token (run from
  Xcode) is retried on the development service. Tokens APNs reports as gone are removed, as for Android.
- Tapping an alert opens the event, as on Android. Me → Alerts → **Send a test alert** works the same way.
- **Apple Watch**: iPhone forwards the alerts to a paired Apple Watch (no watch app needed) when the iPhone is locked
  or asleep. The Watch's first view shows only the title, so iPhone and Watch get a title that always says where
  (`glanceTitle`: "M6.4 earthquake · Near coast of Honshu" when the alert was sent for the magnitude alone).
- **Time Sensitive**: M6+ earthquakes and all tsunami alerts are sent with `interruption-level: time-sensitive`, so they
  come through Focus modes and notification summaries on iPhone and Watch; other alerts are `active`. This needs the
  Time Sensitive Notifications capability (already in `App.entitlements`; no Apple approval needed). People can turn
  it off per app in Settings → Notifications → sisma. Earthquake and tsunami alerts are grouped in separate threads.

**Setup (after the Apple Developer membership is approved):**

1. Apple Developer → Certificates, Identifiers & Profiles → **Keys → +**: name it (e.g. "sisma push"), tick **Apple
   Push Notifications service (APNs)**, Continue, Register, **Download** the `.p8` file (it can be downloaded only once;
   keep it safe). Note the **Key ID**.
2. Vercel → sisma → Settings → Environment Variables (Production), then redeploy:
   - `APNS_KEY_ID` = the Key ID;
   - `APNS_PRIVATE_KEY` = the whole contents of the `.p8` file (including the BEGIN/END lines), as a **Sensitive**
     variable;
   - the Team ID: `APPLE_TEAM_ID` (also used for universal links), or `APNS_TEAM_ID`.
3. Xcode: the Push Notifications capability is already in `App.entitlements`; with the paid team selected, automatic
   signing turns it on for `io.sisma.app`.
4. On the iPhone (not the Simulator for a first test): Me → Alerts → turn alerts on, allow notifications, then **Send a
   test alert**. The Vercel log shows `apns refused the provider token` if the key, Key ID or Team ID is wrong.
5. The Vercel log also shows each step of the iPhone's registration (`push registration` lines, `"platform":"ios"`,
   ending in `"stage":"saved"`), or the step that failed. Once registration and the test alert work, remove the
   logging of the steps that succeed (issue #227); the failure reports stay.

## What you need

- **Apple Developer Program** membership (paid, yearly) for the account that will publish the app.
- **A Mac with the current Xcode** (Mac App Store). The app can't be built or signed on Linux or Windows.
- An **App Store Connect** app record for the bundle ID `io.sisma.app` (My Apps → + → New App).
- Your **Team ID** (Apple Developer → Membership details, 10 characters) set in Vercel as `APPLE_TEAM_ID` (Production),
  then redeploy. It turns on `https://sisma.io/.well-known/apple-app-site-association`, which lets `sisma.io/app` links
  (email sign-in links, shared events) open in the app. Not secret.

## Build and run on your iPhone (step 1)

On the Mac, from a clone of the repository:

```sh
cd mobile
npm ci
npx cap sync ios
npx cap open ios
```

In Xcode:

1. Select the **App** target → **Signing & Capabilities** → *Team*: your team. Keep *Automatically manage signing*.
   Xcode registers the bundle ID and the two capabilities in `App/App.entitlements` (Push Notifications, Associated
   Domains).
2. Connect the iPhone, choose it as the run destination, press **Run**. The first time, on the iPhone: Settings → General
   → VPN & Device Management → trust the developer certificate; and Settings → Privacy & Security → Developer Mode → on.
3. For testers: **Product → Archive → Distribute App → TestFlight & App Store**, then add testers in App Store Connect →
   TestFlight.

Version and build: *General* tab (`MARKETING_VERSION` 1.0, `CURRENT_PROJECT_VERSION` 1). Raise the build number for
every upload.

## Files

- `mobile/ios/App/App/Info.plist`: display name, location permission text (`NSLocationWhenInUseUsageDescription`, used
  by My location), `ITSAppUsesNonExemptEncryption` = false (only standard HTTPS).
- `mobile/ios/App/App/App.entitlements`: `aps-environment` and `applinks:sisma.io`.
- `mobile/ios/App/App/Assets.xcassets`: app icon (1024 × 1024, no transparency), from `mobile/assets`, and the launch
  screen (`Splash.imageset`: brand violet, the sisma mark, wordmark and tagline, the same as the web splash that
  follows), drawn by `mobile/store/make-splash.mjs`; `LaunchScreen.storyboard` shows it aspect-filled on violet.
- `app/src/app/.well-known/apple-app-site-association/route.ts`: universal links (paths `/app/*`).
- After changing plugins or `capacitor.config.ts`: `npx cap sync ios` (or `npm run sync:ios`) and commit the result.

## App Review notes

- Account deletion must be possible in the app (Guideline 5.1.1(v)): the Delete account button on the Me page already does it.
  For accounts that used Sign in with Apple, Apple also expects the app's Apple tokens to be revoked on deletion
  (REST API `auth/revoke`); this needs a Sign in with Apple key and is part of step 5.

Apple can reject apps that are mostly a website in a wrapper (Guideline 4.2, minimum functionality). sisma's native
features (location, push alerts, Sign in with Apple, in-app purchase, sharing) help; submit once steps 2–4 are in.
