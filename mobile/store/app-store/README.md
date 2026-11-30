# App Store submission (iPhone and iPad)

Everything App Store Connect asks for, for the first version. The app build itself: `docs/ios-setup.md`.

## 1. Listing text — `listing.json`

One entry per language (sisma locale → App Store locale): en → English (U.S.), es → Spanish (Spain), fr → French,
de → German, it → Italian, pt → Portuguese (Brazil), ja → Japanese, zh → Chinese (Simplified), id → Indonesian,
tr → Turkish. Check the limits after any edit: `node mobile/store/app-store/check-listing.mjs`.

| App Store Connect field | Where | listing.json |
| --- | --- | --- |
| Name (30) | App Information → Localizable Information | `name` |
| Subtitle (30) | App Information → Localizable Information | `subtitle` |
| Promotional Text (170) | the version page | `promotional_text` (can change any time without review) |
| Description (4000) | the version page | `description` |
| Keywords (100) | the version page | `keywords` |
| What's New | the version page (from the second version on) | `whats_new` |

Same in every language:

| Field | Value |
| --- | --- |
| Support URL | https://sisma.io/help |
| Marketing URL | https://sisma.io |
| Privacy Policy URL | https://sisma.io/privacy |
| Terms of Use (EULA) | Standard Apple EULA, plus the link https://sisma.io/terms already in the description (Guideline 3.1.2 needs a Terms link in the metadata for subscriptions) |
| Copyright | 2026 and the operator's name as on https://sisma.io/terms |
| Primary category | Weather (suggested; alternatives: Utilities, Reference) |
| Secondary category | Education |
| Price | Free, with the in-app subscription `sisma_yearly` (docs/ios-setup.md, step 3) |

## 2. App Privacy (App Store Connect → App Privacy)

From the privacy policy (https://sisma.io/privacy) and the code. **Tracking: No** (no ads, no analytics or advertising
SDKs, no data shared with data brokers).

| Data type | Collected | Linked to the user | Purpose | Why |
| --- | --- | --- | --- | --- |
| Contact Info → Email Address | Yes | Yes | App Functionality | Account sign-in (email, Apple — possibly a private relay address — or Google) |
| Contact Info → Name | Yes | Yes | App Functionality | Display name, from Apple or Google if shared; editable |
| Identifiers → User ID | Yes | Yes | App Functionality | The account id |
| Purchases → Purchase History | Yes | Yes | App Functionality | sisma+ status and the App Store / Google Play / Stripe subscription ids |
| Location → Coarse Location | Yes | Yes | App Functionality | Saved places, and "My location" for alerts rounded to about 1 km |
| Location → Coarse Location | Yes | No | App Functionality | Felt-map positions blurred by up to 500 m, and felt reports rounded to about 10 km, never linked to an account |
| User Content → Other User Content | Yes | No | App Functionality | Felt reports (intensity, optional answers and note), anonymous, never shown to others |

Not collected: precise location (the app reads it on the device but never stores it: distance requests send it to the
server, which only calculates with it), contacts, health, financial info (Apple handles payment), browsing or search
history, diagnostics SDKs, advertising data. Push notification tokens are delivery addresses for alerts, not a declared
data type. If App Store Connect asks about server logs: the hosting provider's request logs (IP address, time) are kept
for a short period for security and are not used to identify people.

## 3. Age rating questionnaire

Answer **None / No** to every content question. Notes for the specific ones:

- User-generated content: **No** — felt-report notes are never shown to other users (the felt map shows only anonymous
  counts by area).
- Unrestricted web access: **No** — the app opens only sisma.io; outside links open in Safari.
- Medical or treatment information: **No** (preparedness tips are general safety advice).
- Expected result: 4+.

## 4. App Review information

- **Sign-in required?** No: everything except alerts and sisma+ works without an account.
- **Demo account:** create one before submitting, with email and password (e.g. an address you control), and enter it
  under Sign-In Information, so the reviewer can see the signed-in screens. Leave it on the free plan: the reviewer
  tests sisma+ with a sandbox purchase.
- **Notes for the reviewer** (paste):

  > sisma shows live earthquakes from public agency feeds (USGS, EMSC, GeoNet, JMA) on a feed, map and 3D globe.
  > No account is needed to browse. Signing in (Sign in with Apple, Google, or email and password; demo account above)
  > adds free official tsunami alerts for saved places (Me → Tsunami alerts). sisma+ is a yearly auto-renewable
  > subscription with a 3-day free trial (Me → Upgrade to sisma+; Restore purchase in the same sheet); it unlocks
  > earthquake push alerts with custom rules (Me → Alerts), more saved places, full history and data charts.
  > Earthquake sounds: Me → turn on "Earthquake sounds", then open any earthquake and tap Listen. Accounts can be
  > deleted in Me → Account → Delete account. sisma is not an official warning service.

- **Export compliance:** the app uses only standard HTTPS (`ITSAppUsesNonExemptEncryption` = NO in Info.plist), so no
  documentation is needed.
- **Content rights:** the app shows third-party data (public seismic and tsunami feeds), credited in the app and on
  https://sisma.io/help; confirm each source's terms are met when App Store Connect asks.

## 5. Screenshots

App Store Connect needs at least one set per device type the app supports (the app runs on iPhone and iPad):

| Device | Simulator | Size (portrait) |
| --- | --- | --- |
| iPhone 6.9" | iPhone 16 Pro Max | 1320 × 2868 |
| iPad 13" | iPad Pro 13-inch | 2064 × 2752 |

App Store Connect scales these down for smaller devices. English screenshots are used for every language that has
none of its own.

On the Mac, in Xcode: choose the Simulator as the run destination, Run, then in the Simulator:

1. Features → Location → Custom Location: 35.68, 139.76 (Tokyo, as in the Google Play screenshots).
2. For the dark look of the Play screenshots: Features → Toggle Appearance (⇧⌘A).
3. Open each screen and press **⌘S** (saved to the Desktop at the exact size above):
   1. Feed (Latest) 2. an earthquake's details 3. Map 4. Region view of a strong quake 5. Globe
   6. Globe depth view 7. Science 8. Me → Alerts (signed in with sisma+) or the sisma+ sheet.
4. Repeat on the iPad Pro 13-inch Simulator.

Two more screens worth including (headlines `ribbon` and `sounds`):

- **Pacific Fire Ribbon** (sisma+): Science → Pacific Fire Ribbon, signed in with a sisma+ account.
- **Earthquake sounds**: Me → turn on Earthquake sounds, open a recent strong earthquake, tap **Listen** and pause
  partway so the waveform shows.

Upload them as they are, or frame them with the store headlines (`../store-text.json`): put the screenshots, in
portrait, in `mobile/store/out/app-store-screens/<locale>/iphone/` and `…/<locale>/ipad/` as `<n>-<name>.png`
(name = feed, detail, map, region, globe, depth, science, alerts, ribbon or sounds; `<n>` sets the order) and run
`NODE_PATH=$(npm root -g) node mobile/store/compose-app-store.mjs [locale]`. The framed JPEGs land in
`mobile/store/out/app-store/<locale>/iphone-6.9/` (1320 × 2868) and `…/ipad-13/` (2064 × 2752). The first English
iPhone set (Feed, Map, Globe, Science, Me) was framed from screenshots taken on 30 Nov 2026.

## 6. Before submitting — still to do

- **Sign in with Apple token revocation on account deletion** (Guideline 5.1.1(v)): done in code (PR #200,
  `lib/apple-signin.ts`); it needs Sign in with Apple ticked on the APNs key (or its own key), docs/ios-setup.md step 2.
- The setup in `docs/ios-setup.md` steps 2–4 (Apple provider in Supabase, the subscription in App Store Connect, the
  APNs key).
