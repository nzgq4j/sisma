# Google Play store listing (en-US)

Paste into Play Console → Grow users → Store presence → Main store listing.
Translations of the short and full description: listings/<locale>.md (es, ja, id, tr, it, pt, zh, fr, de), pasted under
Main store listing → Manage translations. The help centre is English, so the translated help links say so.

## App name (30 max)

Sisma - Earthquake Monitoring

Suggested, with the words people search for (30 used): sisma: Earthquake Map & Alerts

## Short description (80 max, 69 used)

Live earthquake tracker: map, 3D globe and alerts for quakes near you

## Full description (4000 max, 3402 used)

Felt a tremor? Open sisma to see what just happened, where, and how strong.

sisma is a live earthquake tracker for the whole world. It brings together reports from four seismic agencies, USGS, EMSC, GeoNet and JMA, so each earthquake appears once, with its magnitude, depth, time and distance from you. Follow seismic activity from Japan, Indonesia and the Philippines to Turkey, Italy, Greece, California, Mexico, Chile and New Zealand.

WHAT JUST SHOOK?
• A live feed of earthquakes, sorted by latest, nearest or strongest
• Magnitude, depth, time and distance for every event, with its country
• Region view zooms in on any quake and shows the others nearby, so you can follow aftershocks
• Listen to an earthquake: a real seismometer recording from the nearest open station, sped up so you can hear the shaking (turn it on in Me)

LIVE EARTHQUAKE MAP AND 3D GLOBE
• A world map centred on you, with tectonic plate boundaries
• Zoom from the whole planet down to street level
• Spin a 3D globe, then switch to depth view to see how deep each quake struck

TSUNAMI ALERTS, FREE
• Sign in for free to get a notification when an official tsunami warning, threat, watch or advisory is issued for an earthquake within 1,000 km of your location or your saved places
• Official messages from NOAA's U.S. Tsunami Warning Centers and the Japan Meteorological Agency

DID YOU FEEL IT?
• Report the shaking you felt in the first hours after an earthquake
• See where others felt it on a felt map, shown only as anonymous counts by area

SHARE WHAT HAPPENED
• Share any earthquake as a picture with a map of the area, plus ready-written post text and image description that you can edit

UNDERSTAND EARTHQUAKES
• Eight illustrated guides: plate tectonics, fault types, seismic waves, magnitude and intensity, depth and aftershocks, tsunamis, how to prepare, and the Pacific Ring of Fire
• In Depth: long reads on earthquakes, geology and tectonics, with sources

SISMA+ (OPTIONAL SUBSCRIPTION)
• Earthquake alerts on your phone: a push notification when a quake matches your rules
• Up to 5 alert rules, each with its own places, minimum magnitude and quiet hours; magnitude 6 and above still come through
• Up to 10 saved locations (1 on the free plan)
• Full earthquake history beyond the last 7 days
• Advanced filters: place, depth, magnitude, felt and tsunami
• Live charts of worldwide earthquake activity, and the Pacific Fire Ribbon: Ring of Fire earthquakes on a live depth profile

sisma+ is one yearly subscription, with a 3-day free trial for new subscribers. It renews automatically each year until you cancel; manage or cancel it any time in Google Play (Payments & subscriptions). Everything else in sisma is free, with no ads.

Sign in with Google, or with email and password. Available in English, Spanish, Japanese, Indonesian, Turkish, Italian, Portuguese, Chinese, French and German, in light and dark themes.

Data: USGS (U.S. Geological Survey), EMSC (European-Mediterranean Seismological Centre), GeoNet (New Zealand), JMA (Japan Meteorological Agency) and NOAA (tsunami messages).

IMPORTANT
sisma is not an official warning service and does not provide earthquake early warnings. Always follow the instructions of your local authorities.

Help and guides: https://sisma.io/help
Privacy policy: https://sisma.io/privacy
Terms of service: https://sisma.io/terms
Support: support@sisma.io

## Contact details

Play Console → Grow users → Store presence → Store settings → Store listing contact details.

| Field | Value |
|---|---|
| Email | support@sisma.io |
| Website | https://sisma.io/help |

## Publishing with the Google Play Developer API

`play-publish.mjs` updates the store listing text and replaces the screenshots and feature graphic for all 10 languages
in one edit, instead of pasting and uploading in Play Console. It needs Node 18 or later and no packages.

One-time setup (owner):
1. Google Cloud (project io-sisma-app): enable the **Google Play Android Developer API**; the service account
   `play-listing-publisher` creates its key under Keys › Add key › JSON. Keep the key file on your own computer; never
   commit it or paste it anywhere.
2. Play Console › Users and permissions › Invite new users: the service account's email, app permission for sisma
   with the store presence permission only. New access can take up to a day to work.

Each update:
1. Get the images: download the Drive folder `sisma/play store listing/<date>` and unzip it (one folder per language
   with `feature-graphic.jpg`, `phone/`, `tablet-7in/`, `tablet-10in/`), or build them (Graphics, above) into
   `out/store/`.
2. Check on your computer only: `node mobile/store/play-publish.mjs --check --images <folder>`
3. Dry run (reads Google Play, changes nothing, prints what would change):
   `node mobile/store/play-publish.mjs --key <key.json> --images <folder>`
4. Apply: the same with `--apply`. Google then reviews the listing as usual.

Text comes from this file (English) and `listings/<lang>.md`. The English app name stays as it is on Google Play unless
`--en-title-from-file` is given. `--only en,es`, `--no-text` and `--no-images` limit what is sent. Release notes are not
part of the store listing and are not changed.

## Releasing a new Android version with the API

`play-release.mjs` uploads the signed app bundle and releases it on a track with the release notes in all languages.
It shares the sign-in with `play-publish.mjs` (`play-api.mjs`).

One-time: in Play Console › Users and permissions, give the `play-listing-publisher` service account, for sisma,
"Release to production, exclude devices, and use Play App Signing" and "Release apps to testing tracks" as well.

Each release:
1. In the repository: raise `versionCode` and `versionName` in `mobile/android/app/build.gradle` and write
   `mobile/store/release-notes-<versionName>.txt` (`<en-US> … </en-US>` per language, 500 characters at most each).
2. On the computer with the upload keystore: `git pull`, then in `mobile`: `npm install`, `npx cap sync android`.
   Android Studio: open `mobile/android`, File › Sync Project with Gradle Files, Build › Generate Signed App Bundle ›
   release, with the upload keystore. The bundle lands in `mobile/android/app/release/app-release.aab`.
3. In the repository folder: `node mobile/store/play-release.mjs --check` (no network), then the dry run
   `node mobile/store/play-release.mjs --key <key.json>`: it uploads the bundle into an edit (Google checks the
   signature and the version code), shows the current and the new release, and discards the edit.
4. Release: the same with `--apply`. `--rollout 0.2` releases to 20% first (raise it later in Play Console);
   `--track internal` (or `alpha`, `beta`) releases to a test track instead of production.

The key file is the same kind as for the listing; on a second computer, create a new key for the same service account
(Google Cloud › Service accounts › play-listing-publisher › Keys › Add key › JSON) rather than copying the file across,
and delete keys you no longer use.

## Graphics

Upload from `sisma-play-store-<locale>.zip` (one per language; build below). Each zip holds:

| Folder / file | Play Console field | Size |
|---|---|---|
| feature-graphic.jpg | Feature graphic | 1024 × 500 |
| phone/01…08 | Phone screenshots | 1080 × 1920 |
| tablet-7in/01…08 | 7-inch tablet screenshots | 1200 × 1920 |
| tablet-10in/01…08 | 10-inch tablet screenshots | 1250 × 2000 |

App icon: icon-512.png (512 × 512). All images are JPEG (no transparency), under 1 MB each.

Screen order (version 1.3 listing): 1 feed (strongest; 10-inch: Overview) · 2 event details · 3 world map · 4 globe ·
5 Pacific Fire Ribbon (sisma+) · 6 earthquake sound (the strongest quake, Listen, waveform scrubbed; 10-inch also shows its
tsunami message) · 7 Me → Alerts (sisma+) with a notification banner · 8 science article. Region view and globe depth view
are still in capture-screens.mjs (SCREENS=region,depth) but not in the listing: Google Play shows at most 8. Each screenshot shows the app in that language over backdrop.webp, in
a phone or tablet frame, under a two-line headline (white, then sisma violet) from store-text.json. Phone and 7-inch
tablets show the phone layout (360 × 640 and 600 × 960 CSS px); 10-inch tablets the wide layout (1024 × 1638).

Build (location Tokyo; miles for English, kilometres otherwise; times in UTC; dark theme). Version 1.3 used the
earthquakes sisma.io served on 3 Dec 2026, answered from saved files (`FIXTURES=<dir>`, described at the top of
capture-screens.mjs), so the build works on a machine that cannot reach the agencies or the database; the app was
built with `NEXT_PUBLIC_FCM_MIN_BUILD=2` as in production, so Me → Alerts shows this phone as receiving alerts. The
first listing used the 26 Oct – 2 Nov 2026 earthquakes with the times moved forward:

1. In app/: `npm run build`, then `npx next start -p 3100` with that data.
2. `NODE_PATH=$(npm root -g) node mobile/store/capture-screens.mjs` → out/screens/ (Japanese and Chinese need
   fonts-noto-cjk installed; add `FIXTURES=<dir>` to answer the data requests from saved files).
3. `NODE_PATH=$(npm root -g) node mobile/store/compose-store.mjs` → out/store/<locale>/ and out/zips/.

Pass locale codes to either script to build only those. out/ is not committed.
