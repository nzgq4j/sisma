# Earthquake sounds

**Me → Earthquake sounds** (off by default, stored on the device like the felt-map setting) adds a **Listen** card to
earthquake details. Tapping Listen loads a real seismometer recording of the earthquake and plays it sped up 50×
with the seismogram; nothing is fetched until then. With the setting on, the earthquake list shows a sound icon
(next to the tsunami icon) on rows with a recording: rows on screen are checked two at a time through the same cached
service (`meta=1`), and the icon appears only when a recording is confirmed.

## Where the data comes from

- **Stations and waveforms:** the FDSN web services at EarthScope (`service.earthscope.org/fdsnws`, the NSF data
  centre formerly called IRIS). The station service lists open (`includerestricted=false`) vertical channels (BHZ,
  then HHZ) near the epicentre that were operating at the time; dataselect returns their data as miniSEED.
- **Which station:** the nearest one with data, one channel per station (BHZ before HHZ, blank or `00` location before
  others), up to four tried. The search radius grows with magnitude (1.5° below M4 up to 10° from M7,
  `lib/seismo/fdsn.ts`). If none of those has data, up to four more stations are tried out to twice the radius (at
  most 20°): where networks are sparse, or the nearest station is down, a farther recording is better than none.
  Example: the M6.7 near Kamchatka on 28 November 2026 had one open station within 6° (IU.PET), which had sent
  EarthScope no data since mid-November.
- **Window:** from 30 s before the origin, long enough for surface waves to pass the station (about 3 km/s) plus a
  tail that grows with magnitude: 3 to 15 minutes. At least 80% of it must have data.
- **Credit:** the network's name and code, "via EarthScope", and a link to the network's FDSN page, which gives its
  DOI, citation and data licence. Each network sets its own terms.

## Processing (`lib/seismo`)

- `mseed.ts` decodes miniSEED 2: Steim-1 and Steim-2 compression and the integer and float encodings. Each Steim
  record stores its last sample, and the decoder checks the decoded record against it (`verified`).
- `trace.ts` joins the records into one trace, applies a zero-phase Butterworth high-pass at 20 Hz ÷ the speed-up
  (0.4 Hz at 50×, so everything heard is above 20 Hz), decimates to at most 50 Hz, normalises to the peak and packs 16-bit samples, plus an envelope for drawing.
- The app (`components/QuakeSound.tsx`) resamples to 22,050 Hz and plays a WAV through an `<audio>` element, so it is
  heard on iPhone even with the silent switch on.

## API

`GET /api/quake/sound?lat=&lon=&time=<epoch ms>&mag=` returns `{ ok: true, station, network, origin, from, to,
coverage, speedup, records, verified, sound }` or `{ ok: false, reason: 'none' | 'too_soon' }`. Recordings are cached
for 30 days. "None" and "too soon" are not kept in the data cache (stations can deliver data days late or come back
after an outage), only by the CDN: 10 minutes for an earthquake less than a day old, 6 hours after that. The search
stops trying further stations after 40 seconds. `meta=1` leaves out the samples and envelope (their counts instead), for checks.

## Verification

On a preview deployment:
- **2020 Perryville M7.8:** returned station AK.CHN (Chernabura Island, 69 km) with full coverage, and all 152 of
  152 records passed the Steim check.
- **1994 Northridge M6.7:** returned CI.PAS (Pasadena, 34 km), 2 of 2 records verified.
- **M3.5 in the open Pacific:** returned `none`.
