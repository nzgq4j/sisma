import { describe, expect, it } from 'vitest';
import { decodeSteim, parseMseed, sampleRate } from './mseed';
import { decimate, highpass, joinRecords, toSound } from './trace';

/**
 * Packs `values` of `bits` bits each into the low bits of a 32-bit word, high bits first; for Steim-2 the 2-bit `dnib`
 * goes in the top two bits (bits 30–31), whatever the data width (seven 4-bit values leave bits 28–29 unused).
 */
function pack(values: number[], bits: number, dnib: number | null = null): number {
  let w = 0;
  for (const v of values) w = (w * 2 ** bits) + ((v & ((1 << bits) - 1)) >>> 0);
  return (dnib === null ? w : dnib * 2 ** 30 + w) >>> 0;
}

/** One Steim frame (64 bytes, big-endian) from [code, word] pairs; frame 0 also gets x0 and xn. */
function frame(words: [number, number][], x0?: number, xn?: number): Uint8Array {
  const b = new Uint8Array(64), dv = new DataView(b.buffer);
  let codes = 0, w = 1;
  if (x0 !== undefined) { dv.setInt32(4, x0); dv.setInt32(8, xn!); w = 3; }
  for (const [code, word] of words) { codes |= code << (30 - 2 * w); dv.setUint32(w * 4, word); w++; }
  dv.setUint32(0, codes >>> 0);
  return b;
}

const integrate = (x0: number, diffs: number[]) => diffs.slice(1).reduce((acc, d) => [...acc, acc[acc.length - 1] + d], [x0]);

describe('sampleRate', () => {
  it('follows the SEED factor and multiplier rules', () => {
    expect(sampleRate(40, 1)).toBe(40);
    expect(sampleRate(1, -10)).toBe(0.1);
    expect(sampleRate(-10, 1)).toBe(0.1);
    expect(sampleRate(-10, -10)).toBe(0.01);
    expect(sampleRate(0, 1)).toBe(0);
  });
});

describe('decodeSteim', () => {
  it('decodes Steim-1 8-, 16- and 32-bit differences and checks the last sample', () => {
    const diffs = [5, -3, 7, 1, 1000, -2000, 123456];
    const expected = integrate(100, diffs);
    const f = frame([[1, pack([5, -3, 7, 1], 8)], [2, pack([1000, -2000], 16)], [3, 123456]], 100, expected.at(-1));
    const { samples, verified } = decodeSteim(new DataView(f.buffer), diffs.length, 1);
    expect([...samples]).toEqual(expected);
    expect(verified).toBe(true);
  });

  it('decodes every Steim-2 packing', () => {
    const groups: [number, number, number[], number | null][] = [
      [1, 8, [3, -4, 5, -6], null],
      [2, 30, [-300000000], 1],
      [2, 15, [16000, -16000], 2],
      [2, 10, [500, -511, 7], 3],
      [3, 6, [31, -32, 0, 1, -1], 0],
      [3, 5, [15, -16, 2, -2, 9, -9], 1],
      [3, 4, [7, -8, 1, -1, 3, -3, 0], 2],
    ];
    const diffs = groups.flatMap(g => g[2]);
    const expected = integrate(-42, diffs);
    const f = frame(groups.map(([code, bits, vals, dnib]) => [code, pack(vals, bits, dnib)]), -42, expected.at(-1));
    const { samples, verified } = decodeSteim(new DataView(f.buffer), diffs.length, 2);
    expect([...samples]).toEqual(expected);
    expect(verified).toBe(true);
  });

  it('flags a record whose last sample does not match', () => {
    const f = frame([[1, pack([0, 1, 1, 1], 8)]], 10, 999);
    expect(decodeSteim(new DataView(f.buffer), 4, 1).verified).toBe(false);
  });
});

describe('parseMseed', () => {
  /** A 512-byte big-endian data record with blockette 1000 and one Steim-2 frame. */
  function record(): Uint8Array {
    const b = new Uint8Array(512), dv = new DataView(b.buffer);
    b.set(new TextEncoder().encode('000001D UNV    BHZAK'), 0);
    dv.setUint16(20, 2020); dv.setUint16(22, 204); // 22 July
    b[24] = 6; b[25] = 12; b[26] = 44; dv.setUint16(28, 1234); // 06:12:44.1234
    dv.setUint16(30, 4); dv.setInt16(32, 50); dv.setInt16(34, 1);
    b[39] = 1; dv.setUint16(44, 64); dv.setUint16(46, 48);
    dv.setUint16(48, 1000); dv.setUint16(50, 0); b[52] = 11; b[53] = 1; b[54] = 9;
    b.set(frame([[1, pack([9, 1, 2, 3], 8)]], 7, 13), 64);
    return b;
  }

  it('reads the header, time and Steim-2 samples', () => {
    const [r] = parseMseed(record());
    expect(r).toMatchObject({ network: 'AK', station: 'UNV', location: '', channel: 'BHZ', rate: 50, verified: true });
    expect([...r.samples]).toEqual([7, 8, 10, 13]);
    expect(new Date(r.start).toISOString()).toBe('2020-07-22T06:12:44.123Z');
  });

  it('reads consecutive records and stops at junk', () => {
    const two = new Uint8Array(1024 + 10);
    two.set(record(), 0); two.set(record(), 512);
    expect(parseMseed(two)).toHaveLength(2);
  });
});

describe('trace processing', () => {
  it('joins records into a window, holding gaps and reporting coverage', () => {
    const t0 = Date.UTC(2020, 0, 1);
    const rec = (start: number, vals: number[]) => ({ network: 'XX', station: 'S', location: '', channel: 'BHZ', start, rate: 10, samples: Int32Array.from(vals), verified: true });
    const t = joinRecords([rec(t0 + 1000, [5, 6, 7]), rec(t0, [1, 2, 3])], t0, t0 + 2000)!;
    expect(t.data.length).toBe(20);
    expect([...t.data.slice(0, 4)]).toEqual([1, 2, 3, 3]);
    expect([...t.data.slice(10, 14)]).toEqual([5, 6, 7, 7]);
    expect(t.coverage).toBeCloseTo(6 / 20);
  });

  it('high-pass removes a constant offset and keeps a 2 Hz wave', () => {
    const rate = 40, n = 4000;
    const x = Float64Array.from({ length: n }, (_, i) => 1000 + Math.sin((2 * Math.PI * 2 * i) / rate));
    const y = highpass(x, rate, 0.2);
    const mid = y.slice(1000, 3000);
    expect(Math.abs(mid.reduce((s, v) => s + v, 0) / mid.length)).toBeLessThan(0.01);
    expect(Math.max(...mid)).toBeGreaterThan(0.95);
  });

  it('decimates by averaging and packs a peak-normalised sound', () => {
    expect([...decimate(Float64Array.from([1, 3, 5, 7]), 2)]).toEqual([2, 6]);
    const rate = 100, n = 6000;
    const s = toSound({ start: 0, rate, coverage: 1, data: Float64Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 3 * i) / rate)) });
    expect(s.rate).toBe(50);
    const pcm = new Int16Array(Uint8Array.from(Buffer.from(s.pcm, 'base64')).buffer);
    expect(pcm.length).toBe(n / 2);
    expect(Math.max(...pcm)).toBeLessThanOrEqual(32000);
    expect(Math.max(...pcm)).toBeGreaterThan(30000);
    expect(s.envelope.length).toBeGreaterThan(400);
  });
});

describe('station selection', () => {
  const text = `#Network | Station | Location | Channel | Latitude | Longitude | Elevation | Depth | Azimuth | Dip | SensorDescription | Scale | ScaleFreq | ScaleUnits | SampleRate | StartTime | EndTime
AK|CHN||BHZ|54.831|-159.5895|71.0|0.0|0.0|-90.0|Trillium|4.8876E8|0.2|m/s|50.0|2013-06-27T00:00:00.0000|
AK|CHN||HHZ|54.831|-159.5895|71.0|0.0|0.0|-90.0|Trillium|4.8876E8|0.2|m/s|100.0|2013-06-27T00:00:00.0000|
AT|SDPT|10|BHZ|55.3493|-160.476593|74.0|0.0|0.0|-90.0|STS-2|6.2914E8|1.0|M/S|50.0|2002-08-28T00:00:00.0000|
AT|SDPT||BHZ|55.3493|-160.476593|74.0|0.0|0.0|-90.0|STS-2|6.2914E8|1.0|M/S|50.0|2002-08-28T00:00:00.0000|
AK|SII||BHZ|56.5593|-154.1842|492.0|0.0|0.0|-90.0|Trillium|4.8876E8|0.2|m/s|50.0|2013-06-18T00:00:00.0000|`;

  it('parses channels and picks one per station, nearest first, BHZ and the blank location preferred', async () => {
    const { parseChannels, pickChannels } = await import('./fdsn');
    const picked = pickChannels(parseChannels(text, 55.0715, -158.596));
    expect(picked.map(c => `${c.net}.${c.sta}.${c.loc}.${c.cha}`)).toEqual(['AK.CHN..BHZ', 'AT.SDPT..BHZ', 'AK.SII..BHZ']);
    expect(picked[0].distanceKm).toBeGreaterThan(60);
    expect(picked[0].distanceKm).toBeLessThan(75);
  });

  it('sizes the window by distance and magnitude, 3 to 15 minutes from 30 s before the origin', async () => {
    const { windowFor, radiusDeg, widerRadiusDeg } = await import('./fdsn');
    expect(windowFor(0, 10, 3)).toEqual({ from: -30_000, to: 180_000 });
    expect(windowFor(0, 3000, 8).to).toBe(900_000);
    expect(windowFor(0, 529, 7.8).to).toBe(Math.round(120 + 529 / 3 + 45 * 3.8) * 1000);
    expect(radiusDeg(7.8)).toBe(10);
    expect(radiusDeg(3)).toBe(1.5);
    // The wider second search: twice the radius, at most 20° (M6.7: 12°, reaching Magadan and Sakhalin from Kamchatka).
    expect(widerRadiusDeg(6.7)).toBe(12);
    expect(widerRadiusDeg(7.8)).toBe(20);
    expect(widerRadiusDeg(3)).toBe(3);
  });

  it('reads a field from an FDSN text response', async () => {
    const { textField } = await import('./fdsn');
    expect(textField('#Network | Description | StartTime | EndTime | TotalStations\nAK|Alaska Geophysical Network|1987-01-01T00:00:00.0000||320\n', 1)).toBe('Alaska Geophysical Network');
    expect(textField('', 1)).toBeNull();
  });
});
