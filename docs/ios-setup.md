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
| 2 | Sign-in: native **Sign in with Apple** and native **Google** | To do |
| 3 | Purchases: sisma+ through **App Store in-app purchase** | To do |
| 4 | Earthquake and tsunami **push alerts** (APNs) | To do |
| 5 | App Store listing, screenshots, privacy details, review | To do |

Until steps 2–4, the iOS app signs in with email and password, shows "Subscribing in the iPhone app isn’t available
yet" instead of a purchase button, and says alerts arrive in a later version. Everything else works as on the web.

### Step 2 — sign-in (why both)

App Store Review Guideline 4.8: an app that uses a third-party sign-in (Google) for the user's account must also offer
an option that limits data collection and lets people hide their email; Sign in with Apple meets it. The Google
sign-in that works in the Android app can't be reused as is: on iOS the browser sign-in can't hand its result back to the
app, so both sign-ins use the native plugin already installed (`@capgo/capacitor-social-login`), which returns an ID
token for Supabase (`signInWithIdToken`), as on Android.

Needs: in Google Cloud (project io-sisma-app) an **iOS** OAuth client for `io.sisma.app`; its client ID added to
Supabase → Authentication → Google → *Client IDs*; Supabase's Apple provider switched on with `io.sisma.app` as a client
ID; the *Sign in with Apple* capability on the app.

### Step 3 — purchases

Apple requires digital subscriptions sold in the app to use in-app purchase (Guideline 3.1.1). The purchase plugin
already in the app (`@capgo/native-purchases`) supports StoreKit. Needs: a subscription group and a yearly product in App
Store Connect, an App Store Server API key (server side, never in the app), a server route that verifies purchases
(like `/api/play/verify`) and one for App Store Server Notifications (like `/api/play/rtdn`).

### Step 4 — push

The server sends alerts through Firebase Cloud Messaging. For iOS, FCM forwards to APNs once an APNs key is uploaded to
Firebase and the iOS app is registered in the Firebase project; the app then needs the Firebase messaging SDK to get an
FCM token (the current plugin returns a raw APNs token on iOS). The alternative is sending to APNs directly from the
server. To decide in step 4.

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
- `mobile/ios/App/App/Assets.xcassets`: app icon (1024 × 1024, no transparency) and launch screen, from `mobile/assets`.
- `app/src/app/.well-known/apple-app-site-association/route.ts`: universal links (paths `/app/*`).
- After changing plugins or `capacitor.config.ts`: `npx cap sync ios` (or `npm run sync:ios`) and commit the result.

## App Review notes

Apple can reject apps that are mostly a website in a wrapper (Guideline 4.2, minimum functionality). sisma's native
features (location, push alerts, Sign in with Apple, in-app purchase, sharing) help; submit once steps 2–4 are in.
