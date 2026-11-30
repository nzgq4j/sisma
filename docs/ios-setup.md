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
| 3 | Purchases: sisma+ through **App Store in-app purchase** | To do |
| 4 | Earthquake and tsunami **push alerts** (APNs) | To do |
| 5 | App Store listing, screenshots, privacy details, review | To do |

Until steps 3–4, the iOS app shows "Subscribing in the iPhone app isn’t available
yet" instead of a purchase button, and says alerts arrive in a later version. Everything else works as on the web.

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
3. Run the app on an iPhone signed in to an Apple Account, tap **Continue with Apple**.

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

- Account deletion must be possible in the app (Guideline 5.1.1(v)): the Delete account button on the Me page already does it.
  For accounts that used Sign in with Apple, Apple also expects the app's Apple tokens to be revoked on deletion
  (REST API `auth/revoke`); this needs a Sign in with Apple key and is part of step 5.

Apple can reject apps that are mostly a website in a wrapper (Guideline 4.2, minimum functionality). sisma's native
features (location, push alerts, Sign in with Apple, in-app purchase, sharing) help; submit once steps 2–4 are in.
