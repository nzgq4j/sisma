import { describe, expect, it } from 'vitest';
import type { GeoTIFF } from 'geotiff';
import { PATCH_CELLS, patchAround, readPatch, tileName, tilesFor } from './volcano-terrain';

describe('tileName', () => {
  it('names tiles by their south-west corner, as in the bucket (checked: Fuji N35 E138, Cotopaxi S01 W079)', () => {
    expect(tileName(35, 138, 'GLO-30')).toBe('https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N35_00_E138_00_DEM/Copernicus_DSM_COG_10_N35_00_E138_00_DEM.tif');
    expect(tileName(-1, -79, 'GLO-90')).toBe('https://copernicus-dem-90m.s3.amazonaws.com/Copernicus_DSM_COG_30_S01_00_W079_00_DEM/Copernicus_DSM_COG_30_S01_00_W079_00_DEM.tif');
  });
});

describe('patchAround / tilesFor', () => {
  it('makes a 36 km square, wider in longitude away from the equator', () => {
    const p = patchAround(35.3606, 138.7274); // Fuji
    expect((p.north - p.south) * 111.32).toBeCloseTo(36, 6);
    expect((p.east - p.west) * 111.32 * Math.cos((35.3606 * Math.PI) / 180)).toBeCloseTo(36, 6);
    expect(tilesFor(p).map(t => `${t.lat},${t.lon}`)).toEqual(['35,138']);
  });

  it('covers every cell exactly once, across tile edges and the 180° meridian', () => {
    for (const [lat, lon] of [[0.01, 179.95], [-0.68, -78.44], [46.2, -122.18], [-15.0, -173.0]]) {
      const count = new Uint8Array(PATCH_CELLS * PATCH_CELLS);
      const tiles = tilesFor(patchAround(lat, lon));
      for (const t of tiles) for (let r = t.r0; r < t.r1; r++) for (let c = t.c0; c < t.c1; c++) count[r * PATCH_CELLS + c]++;
      expect(count.every(x => x === 1)).toBe(true);
      for (const t of tiles) expect(t.lon).toBeGreaterThanOrEqual(-180);
    }
    // Near the equator and the meridian the patch spans four tiles, the eastern ones named from −180.
    expect(tilesFor(patchAround(0.01, 179.95)).map(t => `${t.lat},${t.lon}`).sort()).toEqual(['-1,-180', '-1,179', '0,-180', '0,179'].sort());
  });
});

describe('readPatch', () => {
  // A stand-in tile: every cell has the tile's own height; records the window asked for.
  const fake = (h: number, calls: number[][]) => ({
    readRasters: async ({ bbox, width, height }: { bbox: number[]; width: number; height: number }) => { calls.push(bbox); return new Float32Array(width * height).fill(h); },
  }) as unknown as GeoTIFF;

  it('fills each block from its tile, uses GLO-90 where GLO-30 is missing, and sea level where there is no tile', async () => {
    const calls: number[][] = [];
    const open = async (url: string) => {
      if (url.includes('N00_00_E179') && url.includes('_10_')) return fake(1000, calls);
      if (url.includes('S01_00_E179') && url.includes('_30_')) return fake(500, calls); // GLO-30 tile not public: GLO-90
      return null; // the tiles east of 180°: ocean
    };
    const p = await readPatch(0.01, 179.95, open);
    expect(p.cells).toBe(PATCH_CELLS);
    expect(p.datasets).toEqual(['GLO-30', 'GLO-90']);
    const h = new Int16Array(Uint8Array.from(Buffer.from(p.heights, 'base64')).buffer);
    expect(h.length).toBe(PATCH_CELLS * PATCH_CELLS);
    expect(h[0]).toBe(1000); // north-west: N00 E179
    expect(h[(PATCH_CELLS - 1) * PATCH_CELLS]).toBe(500); // south-west: S01 E179
    expect(h[PATCH_CELLS - 1]).toBe(0); // north-east: past 180°, no tile
    expect(p.min).toBe(0); expect(p.max).toBe(1000);
    expect(p.ocean).toBeGreaterThan(0.3); expect(p.ocean).toBeLessThan(0.7);
    // Every window stays inside its own tile.
    for (const [w, s, e, n] of calls) { expect(Math.floor(w)).toBe(179); expect(e).toBeLessThanOrEqual(180); expect(n - s).toBeLessThanOrEqual(1); }
  });

  it('treats fill values as sea level', async () => {
    const open = async () => fake(-32767, []);
    const p = await readPatch(35.36, 138.73, open);
    expect(p.min).toBe(0); expect(p.max).toBe(0);
  });
});
