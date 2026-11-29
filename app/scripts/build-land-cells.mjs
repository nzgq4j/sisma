// Builds public/data/land10/ for the zoomed-in globe: Natural Earth 1:10m land (public domain, via the world-atlas
// package's land-10m.json) cut into 10° × 10° cells, so the globe fetches only the cells in view.
//   node scripts/build-land-cells.mjs
// Each cell file holds polygons as rings of integer coordinates in 1e-4° (about 11 m), the first point absolute and
// the rest as differences: { "p": [[[x0, y0, dx1, dy1, …], …hole rings], …] }. index.json lists the cells that hold
// land. Edges a cut runs along (cell boundaries) are marked by the reader, which leaves them out of the coastline.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { geoArea, geoIdentity, geoStream } from 'd3-geo';
import { feature } from 'topojson-client';

const require = createRequire(import.meta.url);
const CELL = 10, Q = 1e4, STEP = 0.25; // cell size (°), quantum (1/°), densifying step along parallels (°)
const out = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'data', 'land10');
const topo = require('world-atlas/land-10m.json');
const land = feature(topo, topo.objects.land);
const polys = land.features.flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)).map(unwrap);

/**
 * Makes a polygon's longitudes continuous across the 180° meridian, so it can be cut on a flat lon/lat grid (cells
 * past ±180 are folded back when stored). A ring round a pole (Antarctica) is closed along that pole.
 */
function unwrap(poly) {
  const rings = poly.map(ring => {
    const o = [[...ring[0]]];
    for (let i = 1; i < ring.length; i++) {
      let x = ring[i][0]; const px = o[i - 1][0];
      while (x - px > 180) x -= 360;
      while (x - px < -180) x += 360;
      o.push([x, ring[i][1]]);
    }
    const shift = o[o.length - 1][0] - o[0][0];
    if (Math.abs(shift) > 180) {
      const lat = Math.sign(o.reduce((a, p) => a + p[1], 0)) * 90;
      o.push([o[o.length - 1][0], lat], [o[0][0], lat], o[0]);
    }
    return o;
  });
  // Holes onto the same side of the meridian as their exterior ring.
  const [ex] = rings, mid = (Math.min(...ex.map(p => p[0])) + Math.max(...ex.map(p => p[0]))) / 2;
  for (const r of rings.slice(1)) {
    const d = Math.round((mid - r[0][0]) / 360) * 360;
    if (d) for (const p of r) p[0] += d;
  }
  return rings;
}

/** Clips one polygon to a lon/lat rectangle (planar, with y flipped so d3's rectangle clip sees screen winding). */
function clip(poly, x0, y0, x1, y1) {
  const res = []; let rings = null, ring = null;
  const sink = {
    point(x, y) { ring?.push([x, -y]); },
    lineStart() { ring = []; }, lineEnd() { if (ring.length > 2) rings.push(ring); ring = null; },
    polygonStart() { rings = []; }, polygonEnd() { if (rings.length) res.push(...splitPolys(rings)); rings = null; },
    sphere() {},
  };
  geoStream({ type: 'Polygon', coordinates: poly }, geoIdentity().reflectY(true).clipExtent([[x0, -y1], [x1, -y0]]).stream(sink));
  return res;
}
/** d3's clip emits the pieces of one polygon as a flat list of rings; holes follow the exterior they belong to. */
function splitPolys(rings) {
  const out = [];
  for (const r of rings) {
    const closed = r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r : [...r, r[0]];
    if (planarArea(closed) > 0 || !out.length) out.push([closed]); else out[out.length - 1].push(closed);
  }
  return out;
}
/** Signed planar area, positive for clockwise in lon/lat seen from above (the exterior winding d3-geo expects). */
function planarArea(r) { let a = 0; for (let i = 1; i < r.length; i++) a += (r[i][0] - r[i - 1][0]) * (r[i][1] + r[i - 1][1]); return a / 2; }

/** Adds points every STEP° along stretches of a cell's top or bottom edge, so they follow the parallel on the globe. */
function densify(ring, y0, y1) {
  const o = [ring[0]];
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
    if (ay === by && (ay === y0 || ay === y1)) {
      const n = Math.floor(Math.abs(bx - ax) / STEP);
      for (let k = 1; k < n; k++) o.push([ax + ((bx - ax) * k) / n, ay]);
    }
    o.push(ring[i]);
  }
  return o;
}
const q = v => Math.round(v * Q);
function encode(ring) {
  const o = []; let px = 0, py = 0;
  for (const [x, y] of ring) {
    const X = q(x), Y = q(y);
    if (o.length && X === px && Y === py) continue;
    o.push(o.length ? X - px : X, o.length ? Y - py : Y); px = X; py = Y;
  }
  return o;
}

fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const cells = new Map();
let total = 0, cellArea = 0;
for (const p of polys) {
  let [bx0, by0, bx1, by1] = [180, 90, -180, -90];
  for (const [x, y] of p[0]) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  const a = geoArea({ type: 'Polygon', coordinates: p }); total += Math.min(a, 4 * Math.PI - a);
  for (let x0 = Math.floor(bx0 / CELL) * CELL; x0 < bx1; x0 += CELL) for (let y0 = Math.floor(by0 / CELL) * CELL; y0 < by1; y0 += CELL) {
    const x1 = x0 + CELL, y1 = y0 + CELL;
    for (let piece of clip(p, x0, y0, x1, y1)) {
      piece = piece.map(r => densify(r, y0, y1));
      let a = geoArea({ type: 'Polygon', coordinates: piece });
      // A piece wound the wrong way covers the rest of the sphere: turn it round.
      if (a > 2 * Math.PI) { piece = piece.map(r => r.slice().reverse()); a = geoArea({ type: 'Polygon', coordinates: piece }); }
      cellArea += a;
      const lon = ((x0 + 180) % 360 + 360) % 360 - 180, dx = lon - x0;
      if (dx) piece = piece.map(r => r.map(([x, y]) => [x + dx, y]));
      const key = `${y0}_${lon}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(piece.map(encode).filter(r => r.length >= 8));
    }
  }
}
let bytes = 0;
for (const [key, list] of cells) {
  const s = JSON.stringify({ p: list.filter(x => x.length) });
  fs.writeFileSync(path.join(out, key + '.json'), s); bytes += s.length;
}
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ cell: CELL, q: Q, cells: [...cells.keys()].sort() }));
console.log('cells', cells.size, 'bytes', bytes, 'land area sr', total.toFixed(5), 'sum of cells sr', cellArea.toFixed(5));
if (Math.abs(total - cellArea) > 1e-4) { console.error('the cells do not add up to the source land area'); process.exit(1); }
