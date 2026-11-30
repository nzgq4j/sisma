// Earthquake sounds: finding a recording of an earthquake through the FDSN web services at EarthScope (the NSF data
// centre formerly called IRIS): the station service lists open seismometer channels near the epicentre, dataselect
// returns their miniSEED data (lib/seismo/mseed.ts). Only open data is requested (includerestricted=false). Each
// network sets its own citation and licence; the app credits the network and links to its FDSN page.
import { distanceKm } from '@/lib/geo';

export const FDSN = 'https://service.earthscope.org/fdsnws';
/** Vertical broadband and high-gain channels, the usual choice for listening. */
export const CHANNELS = ['BHZ', 'HHZ'];
/** How many of the nearest channels are tried before giving up. */
export const TRIES = 4;
/** Share of the window that must have data. */
export const MIN_COVERAGE = 0.8;

export interface Channel { net: string; sta: string; loc: string; cha: string; lat: number; lon: number; rate: number; distanceKm: number }

/** Search radius around the epicentre in degrees: larger earthquakes are recorded well farther away. */
export const radiusDeg = (mag: number) => (mag >= 7 ? 10 : mag >= 6 ? 6 : mag >= 5 ? 4 : mag >= 4 ? 2.5 : 1.5);
/**
 * The second, wider search when no station within radiusDeg has data (sparse networks, or a station that is down):
 * twice the radius, at most 20°. An M6.7 near Kamchatka, for example, has one open station within 6° (IU.PET).
 */
export const widerRadiusDeg = (mag: number) => Math.min(20, 2 * radiusDeg(mag));

/**
 * The window to fetch, from 30 s before the origin: long enough for the surface waves to pass the station
 * (about 3 km/s) plus a tail that grows with magnitude; 3 to 15 minutes.
 */
export function windowFor(origin: number, distKm: number, mag: number): { from: number; to: number } {
  const seconds = Math.round(Math.min(900, Math.max(180, 120 + distKm / 3 + 45 * Math.max(0, mag - 4))));
  return { from: origin - 30_000, to: origin + seconds * 1000 };
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);

/** Station-service query for open vertical channels operating at the time of the earthquake. */
export function channelQuery(lat: number, lon: number, mag: number, origin: number, maxradius = radiusDeg(mag)): string {
  const p = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4), maxradius: String(maxradius), channel: CHANNELS.join(','),
    level: 'channel', format: 'text', starttime: iso(origin), endtime: iso(origin + 60_000), includerestricted: 'false',
  });
  return `${FDSN}/station/1/query?${p}`;
}

/** Parses the station service's channel text (Network|Station|Location|Channel|Latitude|Longitude|…|SampleRate|…). */
export function parseChannels(text: string, lat: number, lon: number): Channel[] {
  const out: Channel[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const f = line.split('|');
    if (f.length < 15) continue;
    const [net, sta, loc, cha] = f.map(s => s.trim());
    const clat = Number(f[4]), clon = Number(f[5]), rate = Number(f[14]);
    if (!Number.isFinite(clat) || !Number.isFinite(clon) || !(rate > 0)) continue;
    out.push({ net, sta, loc, cha, lat: clat, lon: clon, rate, distanceKm: distanceKm(lat, lon, clat, clon) });
  }
  return out;
}

/**
 * The channels to try, nearest first: one per station (BHZ before HHZ, the blank or "00" location before others,
 * which are usually secondary sensors).
 */
export function pickChannels(channels: Channel[], n = TRIES): Channel[] {
  const rank = (c: Channel) => (c.cha === 'BHZ' ? 0 : 1) * 10 + (c.loc === '' ? 0 : c.loc === '00' ? 1 : 2);
  const best = new Map<string, Channel>();
  for (const c of channels) {
    const key = `${c.net}.${c.sta}`, cur = best.get(key);
    if (!cur || rank(c) < rank(cur)) best.set(key, c);
  }
  return [...best.values()].sort((a, b) => a.distanceKm - b.distanceKm).slice(0, n);
}

/** Dataselect URL for one channel and window. */
export function dataQuery(c: Channel, from: number, to: number): string {
  const p = new URLSearchParams({ net: c.net, sta: c.sta, loc: c.loc || '--', cha: c.cha, start: iso(from), end: iso(to) });
  return `${FDSN}/dataselect/1/query?${p}`;
}

/** Station-level query (for the site name) and network-level query (for the network's name). */
export const stationQuery = (c: Channel) => `${FDSN}/station/1/query?${new URLSearchParams({ net: c.net, sta: c.sta, level: 'station', format: 'text' })}`;
export const networkQuery = (net: string) => `${FDSN}/station/1/query?${new URLSearchParams({ net, level: 'network', format: 'text' })}`;

/** Column `col` of the first data row of an FDSN text response (e.g. 5 = SiteName at station level, 1 = Description at network level). */
export function textField(text: string, col: number): string | null {
  const row = text.split('\n').find(l => l.trim() && !l.startsWith('#'));
  return row?.split('|')[col]?.trim() || null;
}

/** The network's page at the FDSN (citation, DOI and data licence). */
export const networkPage = (net: string) => `https://www.fdsn.org/networks/detail/${encodeURIComponent(net)}/`;
