import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { geoArea, geoContains } from 'd3-geo';
import { decodeCell } from './land-cells';

/** Encodes a ring as the cell files do: 1e-4° integers, first point absolute, then differences. */
const enc = (ring: [number, number][]) => ring.flatMap(([x, y], i) => i
  ? [Math.round(x * 1e4) - Math.round(ring[i - 1][0] * 1e4), Math.round(y * 1e4) - Math.round(ring[i - 1][1] * 1e4)]
  : [Math.round(x * 1e4), Math.round(y * 1e4)]);

describe('decodeCell', () => {
  it('restores the polygon and leaves the cut along the cell side out of the coastline', () => {
    // Land in cell 30_-120 cut by its east side (lon −110): a clockwise ring whose edge on x = −110 is the cut.
    const ring: [number, number][] = [[-112, 32], [-110, 32], [-110, 34], [-112, 34], [-112, 32]].reverse() as [number, number][];
    const c = decodeCell('30_-120', { p: [[enc(ring)]] });
    expect(c.land.coordinates[0][0]).toEqual(ring);
    // The cut edge (−110, 34)–(−110, 32) is gone; the other three sides remain, as the lines either side of it.
    expect(c.coast.coordinates).toEqual([[[-112, 32], [-112, 34], [-110, 34]], [[-110, 32], [-112, 32]]]);
  });

  it('reads the built file for Southern California: land at Los Angeles, sea off Santa Monica', () => {
    const dir = path.join(__dirname, '../../public/data/land10');
    const { cell, q, cells } = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    expect(cells).toContain('30_-120');
    const c = decodeCell('30_-120', JSON.parse(fs.readFileSync(path.join(dir, '30_-120.json'), 'utf8')), cell, q);
    expect(geoContains(c.land, [-118.24, 34.05])).toBe(true); // downtown Los Angeles
    expect(geoContains(c.land, [-118.6, 33.9])).toBe(false); // Santa Monica Bay
    expect(geoArea(c.land)).toBeLessThan(geoArea({ type: 'Polygon', coordinates: [[[-120, 30], [-120, 40], [-110, 40], [-110, 30], [-120, 30]]] }));
  });
});
