// Natural Earth 1:10m land for the zoomed-in globe, in 10° × 10° cells fetched as they come into view
// (public/data/land10, built by scripts/build-land-cells.mjs). Each cell gives the land to fill and its coastline:
// the polygon edges minus the cuts along the cell's sides.
import { geoDistance } from 'd3-geo';
import type { MultiLineString, MultiPolygon } from 'geojson';

export interface LandCell { land: MultiPolygon; coast: MultiLineString }
interface Index { cell: number; q: number; cells: string[] }

/** Decodes one cell file: rings of 1e-4° integers, the first point absolute and the rest as differences. */
export function decodeCell(key: string, data: { p: number[][][] }, cell = 10, q = 1e4): LandCell {
  const [y0, x0] = key.split('_').map(Number), X0 = x0 * q, Y0 = y0 * q, X1 = (x0 + cell) * q, Y1 = (y0 + cell) * q;
  const land: MultiPolygon = { type: 'MultiPolygon', coordinates: [] }, coast: MultiLineString = { type: 'MultiLineString', coordinates: [] };
  // An edge lying along one side of the cell is where the land was cut, not coastline.
  const cut = (ax: number, ay: number, bx: number, by: number) =>
    (ax === bx && (ax === X0 || ax === X1)) || (ay === by && (ay === Y0 || ay === Y1));
  for (const poly of data.p) {
    const rings: [number, number][][] = [];
    for (const enc of poly) {
      const pts: [number, number][] = [], ints: [number, number][] = [];
      let x = 0, y = 0;
      for (let i = 0; i < enc.length; i += 2) {
        x = i ? x + enc[i] : enc[i]; y = i ? y + enc[i + 1] : enc[i + 1];
        ints.push([x, y]); pts.push([x / q, y / q]);
      }
      rings.push(pts);
      let line: [number, number][] = [];
      for (let i = 1; i < ints.length; i++) {
        const [ax, ay] = ints[i - 1], [bx, by] = ints[i];
        if (cut(ax, ay, bx, by)) { if (line.length > 1) coast.coordinates.push(line); line = []; continue; }
        if (!line.length) line.push(pts[i - 1]);
        line.push(pts[i]);
      }
      if (line.length > 1) coast.coordinates.push(line);
    }
    if (rings.length) land.coordinates.push(rings);
  }
  return { land, coast };
}

let indexPromise: Promise<Index | null> | null = null;
let index: Index | null = null;
const cache = new Map<string, LandCell>();
const loading = new Set<string>();
/** When a cell last failed to load (offline): it is asked for again after RETRY_MS. */
const failed = new Map<string, number>();
const RETRY_MS = 30_000;

/**
 * The cells needed to cover a view centred on `center` ([lon, lat]) reaching `radius` radians from it, or null while
 * the list of cells is loading. Cells not yet fetched are requested; `ready` is true once every one has arrived. Until
 * then (or while one cannot be loaded) the caller draws the coarser outline instead, so no land goes missing.
 */
export function landInView(center: [number, number], radius: number): { cells: LandCell[]; ready: boolean } | null {
  if (!index) {
    indexPromise ??= fetch('/data/land10/index.json').then(r => (r.ok ? (r.json() as Promise<Index>) : null)).then(d => (index = d))
      .catch(() => null).finally(() => { if (!index) setTimeout(() => { indexPromise = null; }, RETRY_MS); });
    return null;
  }
  const { cell, q } = index, h = cell / 2, reach = radius + (Math.SQRT2 * h * Math.PI) / 180;
  const cells: LandCell[] = [];
  let ready = true;
  for (const key of index.cells) {
    const [y0, x0] = key.split('_').map(Number);
    if (geoDistance([x0 + h, y0 + h], center) > reach) continue;
    const c = cache.get(key);
    if (c) { cells.push(c); continue; }
    ready = false;
    if (loading.has(key) || Date.now() - (failed.get(key) ?? -Infinity) < RETRY_MS) continue;
    loading.add(key);
    fetch(`/data/land10/${key}.json`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(d => { cache.set(key, decodeCell(key, d, cell, q)); failed.delete(key); })
      .catch(() => { failed.set(key, Date.now()); })
      .finally(() => loading.delete(key));
  }
  return { cells, ready };
}
