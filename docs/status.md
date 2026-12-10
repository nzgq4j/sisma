# Project status and handoff

Last updated: 10 December 2026. Read this after CLAUDE.md and README.md: it says where the project stands, what changed
recently, what is still open, and how work is done here. Update it when something here stops being true.

## Where things stand

- **Web** (https://sisma.io): Next.js app in `app/`, deployed by Vercel to production on every merge to `main`.
- **Android app** (`mobile/android`, Capacitor, package `io.sisma.app`): loads https://sisma.io/app, so web changes
  reach installed apps without a new build. Only native changes (plugins, launch screen, manifest, icons) need one.
  - Version **1.3 (versionCode 6)** was uploaded to Google Play and sent for review on 3 Dec 2026. New in this build:
    the purple launch screen (#214), email confirmation and password-reset links that open the app (#208, #211) and the
    "Use email instead" sign-in option (#207). Release notes: `mobile/store/release-notes-1.3.txt`.
  - **Store listing published through the API on 5 Dec 2026** (#234): full descriptions and all graphics for 10 languages;
    Italian (it-IT) and Portuguese (pt-BR) were added as new translations. See "Updating the Google Play listing" below.
  - Play listing for 1.3 (#229): full descriptions in 10 languages (`mobile/store/listing.md`,
    `mobile/store/listings/<locale>.md`) and new screenshots (feed, details, map, globe, Pacific Fire Ribbon, earthquake
    sound, alerts, science). How to rebuild them: the Graphics section of `mobile/store/listing.md`.
- **iOS app** (`mobile/ios`): built and set up in code; waiting for the Apple Developer membership. Remaining steps:
  `docs/ios-setup.md`; App Store listing and screenshots: `mobile/store/app-store/README.md`.
- **Database**: Supabase (see README.md). Migrations in `supabase/migrations/` are applied; follow the migration rule in
  CLAUDE.md.

## Recent changes (late Nov – Dec 2026)

| PR | Change |
|---|---|
| #207 | Android: "Use email instead" under the Google sign-in |
| #208, #211 | Email confirmation and password-reset links open the app (`lib/oauth.ts`, `supabase/templates/`) |
| #209, #210, #212 | Pacific Fire Ribbon: dashboard layout on wide screens, "About this view" sheet, detail window, deeper zoom |
| #214 | Launch screen for Android and iOS (`mobile/store/make-splash.mjs`), Android 1.3 version bump |
| #216 | "Save as my home location" with the town name (`usePlaceName.ts`, `/api/places` reverse lookup) |
| #217, #222 | Notifications: one switch per alert type (earthquake / tsunami); the device status, a turn-on button and **Send a test alert** sit under it (`components/alerts/shared.tsx` AlertDevice) |
| #218–#221, #226 | Android push registration fixed (see below) |
| #223–#225 | Alert rules: choose which saved places an alert watches (`alert_rules.places`); cards label Locations, Countries and Regions |
| #228 | Backlog note for the push logging (issue #227) |
| #229 | Google Play listing for 1.3 |
| #230 | Globe: the Spin switch is on by default and remembered on the device once changed (`sisma.globeSpin`) |
| #233 | Pacific Fire Ribbon share card: sisma.io logo and a violet brand bar |
| #234 | `mobile/store/play-publish.mjs`: store listing text and graphics through the Google Play Developer API (see `mobile/store/listing.md`) |
| #236–#240 | iOS notification channel fix, double tap zooms in on map and globe, phones stay in portrait, Android 1.4 (versionCode 7) with releases through the Play API and native debug symbols |
| #241 | Me: version line at the bottom (app version and build, web version) |
| #242 | Free plan: 24 hours and 7 days; 30 days and the Place filter need sisma+ |
| #243 | Store descriptions: sisma+ history beyond 7 days; Place in the advanced filters |
| #244 | Front page: In Depth section with the newest articles |
| #245 | Website: social links in the footer; data sources on their own page (`/sources`) |
| #246 | Me: Follow sisma card (Substack, Instagram, Threads, Bluesky); Threads in the site footer |
| #247 | Front page: Google's official Google Play badge in the reader's language (`public/badges/google-play/`), the Product Hunt badge and a Product Hunt launch section (`components/site/ProductHunt.tsx`); Google Play trademark line in the footer; Product Hunt added to the privacy policy's service providers |
| #248 | Front page: Open the app, Google Play and Product Hunt in one row |
| #249 | Map and Globe: choosing a Place in the filters zooms the map to its earthquakes and turns the globe to face them (as the desktop Overview already did); help updated in all 10 languages |
| #249 | Me: Delete account moved to a Danger Zone section at the bottom of the page, below a dividing line (`acct.danger_zone`, 10 languages); help steps and the `me` / `delete` screenshots retaken in both themes and all languages |
| #250 | Me: the Danger Zone title is centred between red dashed lines (replaces the grey dividing line); `me` help screenshots retaken |
| #251 | Fire Ribbon: a volcano's terrain in 3D from the Copernicus DEM (from #188) — removed again by the next row |
| #252 | Reverts #251: the volcano terrain view is taken out (owner's decision) and goes back to the backlog (see Open items) |
| #253 | Website footer: the app logo beside a larger sisma.io (22 px), linking to the top (home) or the home page (Privacy, Terms, Data sources) |
| #254 | `.github/workflows/prune-branches.yml`: deletes merged `claude/*` branches (all of them once when this lands, then each one when its pull request merges); branches with later commits, open pull requests or unmerged pull requests are kept |
| #255 | Pacific Fire Ribbon: ×10 stretches land only, the sea floor stays at true scale (profile, 3D, share card); 3D view Turn / Move and Reset view; the status line's data details (published, checked, counts, volcano report) behind an ⓘ button in a sheet |
| #256 | Pacific Fire Ribbon profile: ×10 stretches the sea floor again so the trenches show ("Heights ×10"); the 3D view and share card keep the sea floor at true scale; the key says which; the player's date and time keep a fixed width so the timeline doesn't shift; Controls card docked in the right column on screens ≥ 1280 px (narrower: the 3D view fits above the pull-up card); one toolbar on the 3D view (views as icons, Move, Reset view; search and full screen at the top right above the compass; no heading row); each 3D view frames the earthquakes instead of the whole block (lib/ribbon/frame.ts), Reset view returns there exactly; history playback in 3D no longer moves the window and resets the camera when Play is pressed (the automatic window follows the largest earthquake of the whole range, not of those played so far) |
| #257 | Pacific Fire Ribbon 3D: the written gesture instructions under the view ("Drag to turn…") are removed; the gestures are described in the help centre (Science topic) |
| (this PR) | Pacific Fire Ribbon: earthquakes coloured by magnitude (the app's MAG_SCALE bands) instead of depth in the profile, 3D view, map, lists, search, key and share card; key, share-card text, image description and help in all 10 languages |

**Android 1.4 (versionCode 7) is released** (sent for review on 6 Dec 2026), uploaded by hand in Play Console (release notes:
`mobile/store/release-notes-1.4.txt`). Next releases can use `mobile/store/play-release.mjs` (see the "Releasing a new
Android version with the API" section of `mobile/store/listing.md`). From the next build, release bundles carry the
native libraries' symbol tables (`ndk.debugSymbolLevel`), for readable native crash reports.

**Native changes in Android 1.4 and waiting for the first iPhone build:** phones stay in portrait
(`MainActivity.java` for Android phones under 600 dp smallest width; `UISupportedInterfaceOrientations` in iOS
`Info.plist`); tablets and iPad still rotate. Raise versionCode/versionName and write release notes when releasing.

## Product Hunt launch

- sisma launches on Product Hunt on **Thursday 10 December 2026 at 12:01 AM Pacific** (`SITE.productHunt` in
  `lib/site.ts`). The launch page (text, gallery, links, first comment) is edited through the Product Hunt connector;
  changes to a scheduled launch can need the owner's confirmation.
- The front page shows Product Hunt's badge in one row with the hero buttons (Open the app, Google Play; it wraps
  below them on narrow screens) and a launch section after the features
  (`components/site/ProductHunt.tsx`). Until launch time the section gives the date in the reader's language; from then
  on it says sisma is on Product Hunt, without a new deployment. The badge image is served by Product Hunt (it changes
  after the launch), which is why the privacy policy lists Product Hunt. Remove both when the launch is no longer news.

## Push notifications: how they work and what was learned

- `lib/push-client.ts` registers the device: Android through Firebase (FCM), iOS through APNs, browsers through web
  push. The token is saved with `POST /api/push/register` in `push_tokens` (kind `fcm`, `apns` or `webpush`).
- In the apps, a signed-in person whose notifications are already allowed is registered automatically when the app starts
  (`PushSync` in `components/PushDevice.tsx`). Turning on earthquake or tsunami alerts also turns on notifications.
- **The bug that blocked Android for weeks (#226):** on Android, `PushNotifications.addListener` returns the listener
  handle itself, not a promise. The clean-up code called `.then()` on it, threw, and lost the token Firebase had returned.
  Listeners are now removed with `removeListener()`, which accepts either form, and the answer is passed on before any
  clean-up. Firebase, the Google Cloud project and the API key were all fine.
- Every step has a time limit, and the switch is always freed after 90 seconds at most.
- **Diagnosis:** each step of registering writes a line to the Vercel runtime log (`push registration`, with `stage`,
  `platform` and the app release): `start`, `permission_answer`, `channel_ok`, `register_called`, `token_received`,
  `saved`, or the failure. On the phone, Android Studio's Logcat filtered on `package:io.sisma.app` shows the native side.
- The success lines are temporary: remove them after iOS push is confirmed (issue #227). Keep the failure reports.

## Open items

- **Issue #227**: remove the push success-step logging once an iPhone registers and receives a test alert.
- **iOS**: Apple Developer membership, then `docs/ios-setup.md` steps 2–4 (Sign in with Apple, the subscription in App
  Store Connect, the APNs key) and the App Store submission.
- **Backlog: volcano terrain in 3D** (Fire Ribbon → a volcano's details → Terrain in 3D, Copernicus DEM, sisma+).
  Shelved by the owner on 10 Dec 2026; not planned. The working version is commit `b507981` (#251, reapplied from #188
  onto the current Fire Ribbon and tested with real tiles); to bring it back, revert this PR's revert commit and
  re-run the checks. It adds `geotiff` and needs the Copernicus licence notice in the view.
- `mobile/`: `npm install` reports 7 audit warnings (5 moderate, 1 high, 1 critical), not yet reviewed. Do not run
  `npm audit fix --force`: it can force major upgrades of the Capacitor plugins.
- Merged `claude/*` branches are deleted by the Prune merged branches workflow (`.github/workflows/prune-branches.yml`); cloud
  sessions cannot delete branches or change repository settings themselves (the session proxy refuses with HTTP 403).

## Working on the Android app locally (Windows, Android Studio)

1. `git pull` in the repository folder. If Git refuses because local files would be overwritten (generated splash
   images, for example), set them aside with `git stash push -m "<note>" -- mobile/android`, then pull.
2. `cd mobile`, `npm install`, `npx cap sync android`, `cd ..`.
3. Android Studio: open `mobile/android`, **File → Sync Project with Gradle Files**, choose the device, **Run**.
   The Android module must stay named `app`.
4. Release: raise `versionCode` and `versionName` in `mobile/android/app/build.gradle`, then **Build → Generate Signed
   App Bundle** with the upload keystore, and upload `app-release.aab` in Play Console. Release notes go in
   `mobile/store/release-notes-<version>.txt`, all 10 languages, each under 500 characters.

## Updating the Google Play listing (the owner runs this on the Mac)

The listing is updated with `mobile/store/play-publish.mjs` (Google Play Developer API), not by hand in Play Console.
Full reference: the "Publishing with the Google Play Developer API" section of `mobile/store/listing.md`.

- **Text** comes from the repository: `mobile/store/listing.md` (English) and `mobile/store/listings/<lang>.md`. Change
  those files in a PR first.
- **Images** live in Google Drive: `sisma/play store listing/<date>/<lang>/` with `feature-graphic.jpg`, `phone/`,
  `tablet-7in/` and `tablet-10in/` (each 2–8 JPEGs, uploaded in file-name order). A cloud session builds them
  (Graphics section of listing.md) and uploads them to a new dated folder; the Drive connector takes files up to about
  7.5 MB, so upload the images unzipped, not the zips.
- **Credentials:** the service account `play-listing-publisher` in the Google Cloud project io-sisma-app, invited in
  Play Console with the store presence permission for sisma only. Its JSON key stays on the owner's Mac (Downloads);
  it is never committed, pasted in chat or stored in a cloud environment. Cloud sessions cannot run the publisher.
- **App releases** use `mobile/store/play-release.mjs` the same way (dry run, then `--apply`); see listing.md.
- **Commands** (in the repository folder on the Mac; Google Drive is mounted under `~/Library/CloudStorage`):
  ```
  git pull
  node mobile/store/play-publish.mjs --key ~/Downloads/<key file>.json \
    --images ~/Library/CloudStorage/GoogleDrive-*/My\ Drive/sisma/play\ store\ listing/<date>
  ```
  That is a dry run: it prints every change and discards the edit. Review it with the owner (new languages, app name
  changes), then run the same command with `--apply`. Google reviews listing changes as usual.
- The English app name on Google Play is "sisma: Earthquake Map & Alerts" and is kept unless `--en-title-from-file`.

## How work is done here

- One branch per change (`claude/<topic>`), a pull request, and the owner decides: "merge and deploy #N" means a squash
  merge to `main`; Vercel then deploys production. Check that the production deployment for the merge commit is READY
  before saying it is live.
- Do not merge, push to `main` or make other outward-facing changes without the owner asking.
- Verify instead of guessing: check the code, the database, the deployment or the logs, and say plainly what was and
  was not verified. When something fails, say so with the evidence.
- When the owner asks for text (release notes, listing copy), give it directly in the chat as well as in the repository.
- Every user-facing change follows the CLAUDE.md rules: 10 languages, help centre updated, entitlements re-checked on
  the server.
- Secrets never go into the repository, the app or `NEXT_PUBLIC_*` variables, and are never asked for in chat. The
  repository is public: keep account details and anything admin-only out of it.
