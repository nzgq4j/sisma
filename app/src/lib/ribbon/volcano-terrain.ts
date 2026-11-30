// Detailed terrain around one volcano for Science → Pacific Fire Ribbon (GET /api/science/ribbon/volcano-terrain):
// a square patch of the Copernicus DEM read straight from the public Cloud Optimized GeoTIFFs on AWS
// (registry.opendata.aws/copernicus-dem), resampled to a regular grid. GLO-30 (1 arc second, about 30 m) where its tile
// is public, else GLO-90 (3 arc seconds); open ocean has no tiles and is height 0 (the data's own convention). The
// Copernicus DEM is a surface model: heights include vegetation and buildings. Only byte ranges of each tile are read.
import { fromUrl, type GeoTIFF } from 'geotiff';

/** Side of the patch (km) and cells per side: 100 m cells. */
export const PATCH_KM = 36;
export const PATCH_CELLS = 360;
const KM_PER_DEG = 111.32;

export const GLO30 = 'https://copernicus-dem-30m.s3.amazonaws.com';
export const GLO90 = 'https://copernicus-dem-90m.s3.amazonaws.com';
/** The notices the licence asks for when the data is adapted (dataspace.copernicus.eu, COP-DEM, "User Obligations"). */
export const NOTICE = {
  'GLO-30': 'Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
  'GLO-90': 'Produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
} as const;
export type Dataset = keyof typeof NOTICE;

/** Tile name for the 1° × 1° tile whose south-west corner is (lat, lon), e.g. Copernicus_DSM_COG_10_N35_00_E138_00_DEM. */
export function tileName(lat: number, lon: number, ds: Dataset): string {
  const ns = `${lat < 0 ? 'S' : 'N'}${String(Math.abs(lat)).padStart(2, '0')}_00`;
  const ew = `${lon < 0 ? 'W' : 'E'}${String(Math.abs(lon)).padStart(3, '0')}_00`;
  const name = `Copernicus_DSM_COG_${ds === 'GLO-30' ? 10 : 30}_${ns}_${ew}_DEM`;
  return `${ds === 'GLO-30' ? GLO30 : GLO90}/${name}/${name}.tif`;
}

export interface Patch { south: number; north: number; west: number; east: number; dLat: number; dLon: number }

/** The patch centred on (lat, lon): PATCH_KM square, as degrees (cells are equal in km, not in degrees). */
export function patchAround(lat: number, lon: number, km = PATCH_KM, cells = PATCH_CELLS): Patch {
  const hLat = km / 2 / KM_PER_DEG, hLon = km / 2 / (KM_PER_DEG * Math.cos((lat * Math.PI) / 180));
  return { south: lat - hLat, north: lat + hLat, west: lon - hLon, east: lon + hLon, dLat: (2 * hLat) / cells, dLon: (2 * hLon) / cells };
}

/** The 1° tiles the patch touches (south-west corners), and for each the block of output cells whose centres fall in it. */
export function tilesFor(p: Patch, cells = PATCH_CELLS) {
  const out: { lat: number; lon: number; r0: number; r1: number; c0: number; c1: number }[] = [];
  for (let lat = Math.floor(p.south); lat < p.north; lat++) {
    for (let lon = Math.floor(p.west); lon < p.east; lon++) {
      // Row 0 is the northern edge. A cell belongs to the tile its centre falls in.
      const r0 = Math.max(0, Math.ceil((p.north - (lat + 1)) / p.dLat - 0.5)), r1 = Math.min(cells, Math.ceil((p.north - lat) / p.dLat - 0.5));
      const c0 = Math.max(0, Math.ceil((lon - p.west) / p.dLon - 0.5)), c1 = Math.min(cells, Math.ceil((lon + 1 - p.west) / p.dLon - 0.5));
      if (r1 > r0 && c1 > c0) out.push({ lat, lon: ((lon + 540) % 360) - 180, r0, r1, c0, c1 });
    }
  }
  return out;
}

export interface TerrainPatch {
  sizeKm: number; cells: number; cellM: number;
  /** Heights in metres, row 0 at the north edge, as little-endian Int16 in base64. */
  heights: string;
  min: number; max: number;
  datasets: Dataset[];
  /** Share of the patch with no tile (open ocean, height 0). */
  ocean: number;
}

/** Opens one tile: GLO-30, else GLO-90; null when neither exists (open ocean). */
async function openTile(lat: number, lon: number, open: (url: string) => Promise<GeoTIFF | null>): Promise<{ tiff: GeoTIFF; ds: Dataset } | null> {
  for (const ds of ['GLO-30', 'GLO-90'] as Dataset[]) {
    const tiff = await open(tileName(lat, lon, ds));
    if (tiff) return { tiff, ds };
  }
  return null;
}

/** A tile that exists (HEAD 200), opened for range reads; null on 403/404 (missing or not public). */
export async function openUrl(url: string): Promise<GeoTIFF | null> {
  const h = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15_000) });
  if (h.status === 404 || h.status === 403) return null;
  if (!h.ok) throw new Error(`Copernicus tile ${h.status}`);
  return fromUrl(url, { allowFullFile: false });
}

/** Reads the patch around (lat, lon). `open` is injectable for tests. */
export async function readPatch(lat: number, lon: number, open: (url: string) => Promise<GeoTIFF | null> = openUrl): Promise<TerrainPatch> {
  const p = patchAround(lat, lon), n = PATCH_CELLS;
  const out = new Int16Array(n * n);
  const used = new Set<Dataset>();
  let oceanCells = 0;
  for (const t of tilesFor(p)) {
    const tile = await openTile(t.lat, t.lon, open);
    const rows = t.r1 - t.r0, cols = t.c1 - t.c0;
    if (!tile) { oceanCells += rows * cols; continue; }
    used.add(tile.ds);
    // The block's outer edges in degrees, kept inside the tile (a cell centre in the tile can have an edge just outside).
    const w = Math.max(t.lon, p.west + t.c0 * p.dLon), e = Math.min(t.lon + 1, p.west + t.c1 * p.dLon);
    const nEdge = Math.min(t.lat + 1, p.north - t.r0 * p.dLat), s = Math.max(t.lat, p.north - t.r1 * p.dLat);
    const ras = await tile.tiff.readRasters({ bbox: [w, s, e, nEdge], width: cols, height: rows, resampleMethod: 'bilinear', interleave: true });
    const v = ras as unknown as ArrayLike<number>;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const h = v[r * cols + c];
        // Voids and fill values (large negatives) as sea level.
        out[(t.r0 + r) * n + t.c0 + c] = Number.isFinite(h) && h > -500 ? Math.round(h) : 0;
      }
    }
  }
  let min = Infinity, max = -Infinity;
  for (const h of out) { if (h < min) min = h; if (h > max) max = h; }
  return {
    sizeKm: PATCH_KM, cells: n, cellM: (PATCH_KM * 1000) / n,
    heights: Buffer.from(out.buffer).toString('base64'), min, max,
    datasets: (['GLO-30', 'GLO-90'] as Dataset[]).filter(d => used.has(d)), ocean: oceanCells / (n * n),
  };
}
