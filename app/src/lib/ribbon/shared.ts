// Pacific Fire Ribbon: what GET /api/science/ribbon sends and how the page draws it. No server-only imports: shared by
// the API (lib/ribbon/feed.ts) and the page (components/science/FireRibbon.tsx).

export type Period = 'hour' | 'day' | 'week' | 'month';
import { MAG_SCALE, magColor } from '@/lib/theme';

export const PERIODS: Period[] = ['hour', 'day', 'week', 'month'];
export const PERIOD_MS: Record<Period, number> = { hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 };
/** Minimum magnitudes the page offers; 0 = every earthquake in the feed. */
export const MIN_MAGS = [0, 2.5, 4.5] as const;
export type MinMag = (typeof MIN_MAGS)[number];
/** The page asks for new data this often (the API keeps each USGS download for the same time). */
export const POLL_MS = 3_600_000;
/** Data older than this (from the USGS publication time) is shown as out of date. */
export const STALE_MS = 2 * POLL_MS;

export const GROUPS = ['southern_andes', 'central_andes', 'northern_andes', 'central_america', 'mexico', 'western_us', 'western_canada',
  'alaska', 'aleutians', 'kamchatka', 'kurils', 'japan', 'ryukyu', 'philippines', 'sangihe_halmahera', 'png', 'solomons', 'vanuatu',
  'fiji', 'tonga', 'kermadec', 'new_zealand'] as const;
export type GroupId = (typeof GROUPS)[number];

/** One earthquake, as sent: every field from the USGS summary feeds that the page shows, plus its route position. */
export interface RibbonQuake {
  id: string; time: number; updated: number;
  lat: number; lon: number; depth: number;
  mag: number | null; magType: string | null; place: string | null;
  status: string | null; net: string | null; sig: number | null;
  felt: number | null; cdi: number | null; mmi: number | null; alert: string | null; tsunami: boolean;
  nst: number | null; gap: number | null; rms: number | null; dmin: number | null;
  /** Uncertainties, km (horizontal, depth) and magnitude units, from the CSV feed; null when not reported. */
  hErr: number | null; dErr: number | null; magErr: number | null;
  url: string;
  /** Route position, km: x along the route, y to the left of it (the Pacific side on most of the route). */
  x: number; y: number;
  /** Region (index into GROUPS): the one it is beside, or the two a stretch without a volcanic arc joins. */
  from: number; to: number;
}

/** Field order of each row in the API response (rows are arrays, to keep the month's data small). */
export const COLUMNS = ['id', 'time', 'updated', 'lat', 'lon', 'depth', 'mag', 'magType', 'place', 'status', 'net', 'sig', 'felt', 'cdi', 'mmi',
  'alert', 'tsunami', 'nst', 'gap', 'rms', 'dmin', 'hErr', 'dErr', 'magErr', 'url', 'x', 'y', 'from', 'to'] as const satisfies readonly (keyof RibbonQuake)[];
export type Row = unknown[];
export const toRow = (q: RibbonQuake): Row => COLUMNS.map(c => q[c]);
export const fromRow = (r: Row): RibbonQuake => Object.fromEntries(COLUMNS.map((c, i) => [c, r[i]])) as unknown as RibbonQuake;

export interface RibbonResponse {
  period: Period; min: MinMag;
  /** When the server downloaded the feed, and when USGS generated it (ms since 1970). */
  retrieved: number; generated: number | null;
  /** Events in the USGS feed; earthquakes among them; earthquakes on the ribbon (before the magnitude filter). */
  counts: { feed: number; earthquakes: number; ribbon: number };
  lengthKm: number;
  regions: { group: GroupId; x0: number; x1: number }[];
  gaps: { x0: number; x1: number }[];
  corridor: { leftKm: number; rightKm: number; endKm: number };
  columns: readonly string[];
  rows: Row[];
}

/** Depth classes (upper bounds, km) and their colours, from the brief; checked for colour-vision separation on the
 * ribbon's dark panel (docs/fire-ribbon.md). Used for the analysis's depth distribution; earthquake markers are coloured
 * by magnitude (quakeColour). */
export const DEPTH_BANDS: { max: number; color: string }[] = [
  { max: 10, color: '#DE3B3B' }, // red
  { max: 35, color: '#FF8A2A' }, // orange
  { max: 70, color: '#FFE066' }, // amber
  { max: 150, color: '#2FC9D8' }, // cyan
  { max: 300, color: '#3D7BFF' }, // blue
  { max: 500, color: '#B7A1FF' }, // violet
  { max: Infinity, color: '#A23FE0' }, // deep purple
];
export const depthBand = (km: number) => DEPTH_BANDS.findIndex(b => km < b.max);
export const depthColour = (km: number) => DEPTH_BANDS[depthBand(km)].color;
/** Earthquake marker colour on the ribbon (profile, 3D, map, lists, share card): the app's magnitude bands, as the
 *  MAG_SCALE fills used by the maps in dark mode (every ribbon canvas is dark). Size shows magnitude too; depth is the
 *  position, so colour is never the only cue. */
export const quakeColour = (mag: number | null) => magColor(mag ?? 0).fill;
/** The magnitude bands for keys, smallest first: colour and label (< M3, M3 … M6, M7+). */
export const MAG_KEY = [...MAG_SCALE].reverse().map(([min, fill], i) => ({ color: fill, label: i === 0 ? '< M3' : min === 7 ? 'M7+' : `M${min}` }));

/** Marker radius (CSS px) from magnitude: grows by 45% per magnitude unit, from 1.5 px (M2.5 and below) to 11 px. */
export const markerRadius = (mag: number | null) => Math.max(1.5, Math.min(11, 0.8 + 1.2 * 1.45 ** ((mag ?? 0) - 2.5)));
/** Marker opacity from age: 1 for the last 24 hours (the last hour for the past-day view, the last 5 minutes for the
 * past-hour view), then fading linearly to
 * 0.35 at the start of the period, so recent earthquakes stand out. */
export function markerOpacity(ageMs: number, period: Period) {
  const fresh = period === 'hour' ? 300_000 : period === 'day' ? 3_600_000 : 86_400_000;
  if (ageMs <= fresh) return 1;
  return 1 - 0.65 * Math.min(1, (ageMs - fresh) / (PERIOD_MS[period] - fresh));
}

/** The terrain profile (GET /api/science/ribbon/terrain), from NOAA ETOPO 2022 (60 arc-second), heights in metres above
 * the EGM2008 geoid. crest[i]: the highest cell within params.crestBandKm of the route for x in [i·step, (i+1)·step);
 * trench[i]: the deepest cell within params.trenchBandKm, and trenchY[i] its distance from the route (km, + = left).
 * null = no cell there. */
export interface TerrainResponse {
  builtAt: number; source: string;
  params: { lengthKm: number; crestStepKm: number; crestBandKm: number; crestGrid: string; trenchStepKm: number; trenchBandKm: number; trenchGrid: string; pieces: number;
    /** Stretches of route [from, to] km where the trench was read at every cell (Tonga). */
    trenchFullKm?: [number, number][] };
  crest: (number | null)[]; trench: (number | null)[]; trenchY: (number | null)[];
}
/** Relief modes: the same vertical scale as earthquake depth, or land heights exaggerated (the sea floor and earthquake
 * depths never are, so an earthquake is never drawn above the sea floor because of the stretch). */
export const RELIEF = { scientific: 1, enhanced: 10 } as const;
export type Relief = keyof typeof RELIEF;

/** A terrain height (m) as drawn: land above sea level × the relief factor, the sea floor at true scale. */
export function reliefHeight(m: number, relief: number): number {
  return m > 0 ? m * relief : m;
}

/** A window of the 3D terrain grid (GET /api/science/ribbon/terrain3d): mean ETOPO 2022 height (m, EGM2008) per
 * 10 km × 10 km cell. rows[i] is x = (x0bin + i) · stepKm along the route; rows[i][j] is y = y0Km + j · stepKm across
 * it (+ = left, the Pacific side on most of the route); null = no cell. */
export interface Terrain3DResponse {
  stepKm: number; y0Km: number; x0bin: number; rows: (number | null)[][];
  /** True north at the window's centre, as a unit vector [along the route, to the left of it]. */
  north: [number, number];
}
export const GRID_STEP_KM = 10;
export const GRID_Y0_KM = -700;
export const GRID_Y1_KM = 400;
/** Longest window the 3D view asks for (km). */
export const WINDOW_MAX_KM = 4000;
/**
 * 3D view: scene Z for a distance across the route (y, + = left of the direction of travel). Three.js is right-handed:
 * facing along +X with +Y up, the left is -Z. Putting the left side at -Z keeps the geography the right way round (not
 * a mirror image): seen from above with the route running left to right, the left (Pacific) side is at the top.
 */
export const sceneZ = (y: number) => -y;

/** What GET /api/science/ribbon/history sends: earthquakes from the USGS catalogue for a range of whole UTC days. */
export interface HistoryResponse {
  start: string; end: string; min: MinMag;
  /** Range searched, ms: from the start of the first day to the end of the last (or the time of the request). */
  from: number; to: number;
  retrieved: number;
  /** Earthquakes the searches found worldwide, and those on the ribbon. */
  counts: { earthquakes: number; ribbon: number };
  columns: readonly string[];
  /** Same columns as the live API; url is left empty (the page rebuilds it from the id). */
  rows: Row[];
}
