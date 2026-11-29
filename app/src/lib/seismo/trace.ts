// Earthquake sounds: one continuous trace from miniSEED records (lib/seismo/mseed.ts), filtered and scaled for
// listening. The recording is high-passed (to drop drift and the longest periods, which stay inaudible even when
// sped up), decimated to at most MAX_RATE samples per second, normalised to its peak and packed as 16-bit integers;
// an envelope (min/max per bucket) is kept for drawing the seismogram.
import type { MseedRecord } from './mseed';

/** Playback speed-up: 100× brings ground motion of about 0.2–20 Hz to 20–2000 Hz. */
export const SPEEDUP = 100;
/** Corner of the high-pass filter, Hz of ground motion (20 Hz once sped up). */
export const HIGHPASS_HZ = 0.2;
/** Highest sample rate kept (Hz of ground motion); 100 Hz channels are halved. */
export const MAX_RATE = 50;
/** Points in the drawn envelope. */
export const ENVELOPE_POINTS = 480;

export interface Trace { start: number; rate: number; data: Float64Array; coverage: number }

/**
 * Joins the records of one channel into a trace from `from` to `to` (epoch ms). Gaps are held at the last value (and
 * count against `coverage`, the share of the window with data); records with another sample rate are dropped.
 */
export function joinRecords(records: MseedRecord[], from: number, to: number): Trace | null {
  if (!records.length) return null;
  const sorted = [...records].sort((a, b) => a.start - b.start);
  const rate = sorted[0].rate;
  const n = Math.max(0, Math.round(((to - from) / 1000) * rate));
  if (!n) return null;
  const data = new Float64Array(n);
  const filled = new Uint8Array(n);
  for (const r of sorted) {
    if (Math.abs(r.rate - rate) > 1e-6) continue;
    const i0 = Math.round(((r.start - from) / 1000) * rate);
    for (let k = 0; k < r.samples.length; k++) {
      const i = i0 + k;
      if (i < 0 || i >= n) continue;
      data[i] = r.samples[k]; filled[i] = 1;
    }
  }
  let have = 0, last = NaN;
  for (let i = 0; i < n; i++) {
    if (filled[i]) { have++; last = data[i]; } else if (!Number.isNaN(last)) data[i] = last;
  }
  // Leading gap: hold the first value.
  const first = filled.indexOf(1);
  if (first > 0) data.fill(data[first], 0, first);
  return have ? { start: from, rate, data, coverage: have / n } : null;
}

/** Second-order Butterworth high-pass (RBJ biquad), applied forward then backward so it adds no phase delay. */
export function highpass(x: Float64Array, rate: number, cornerHz: number): Float64Array {
  const w = (2 * Math.PI * cornerHz) / rate, cos = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2;
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0, b1 = -(1 + cos) / a0, b2 = (1 + cos) / 2 / a0, a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  const pass = (src: Float64Array) => {
    const y = new Float64Array(src.length);
    let x1 = src[0], x2 = src[0], y1 = 0, y2 = 0;
    for (let i = 0; i < src.length; i++) {
      const v = b0 * src[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = src[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  };
  const mean = x.reduce((s, v) => s + v, 0) / (x.length || 1);
  const fwd = pass(x.map(v => v - mean));
  return pass(fwd.reverse()).reverse();
}

/** Integer decimation by averaging `factor` samples (a simple anti-alias low-pass). */
export function decimate(x: Float64Array, factor: number): Float64Array {
  if (factor <= 1) return x;
  const out = new Float64Array(Math.floor(x.length / factor));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += x[i * factor + k];
    out[i] = s / factor;
  }
  return out;
}

export interface Sound {
  /** First sample, epoch ms. */
  start: number;
  /** Samples per second of ground motion (play at rate × SPEEDUP). */
  rate: number;
  /** Peak-normalised samples, int16 little-endian, base64. */
  pcm: string;
  /** Seismogram envelope: [min, max] per bucket, scaled to −1…1. */
  envelope: [number, number][];
  /** Peak of the filtered trace in counts (for reference; not calibrated to ground motion). */
  peakCounts: number;
}

/** Filters, decimates and packs a trace for playback and drawing. */
export function toSound(t: Trace): Sound {
  const factor = Math.max(1, Math.ceil(t.rate / MAX_RATE - 1e-9));
  const filtered = highpass(t.data, t.rate, HIGHPASS_HZ);
  const x = decimate(filtered, factor);
  const rate = t.rate / factor;
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? 32000 / peak : 0;
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) pcm[i] = Math.round(x[i] * scale);
  const envelope: [number, number][] = [];
  const per = Math.max(1, Math.floor(x.length / ENVELOPE_POINTS));
  for (let i = 0; i < x.length; i += per) {
    let lo = 0, hi = 0;
    for (let k = i; k < Math.min(x.length, i + per); k++) { lo = Math.min(lo, x[k]); hi = Math.max(hi, x[k]); }
    envelope.push([peak ? Math.round((lo / peak) * 1000) / 1000 : 0, peak ? Math.round((hi / peak) * 1000) / 1000 : 0]);
  }
  return { start: t.start, rate, pcm: Buffer.from(pcm.buffer).toString('base64'), envelope, peakCounts: Math.round(peak) };
}
