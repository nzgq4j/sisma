// miniSEED 2 reader for the waveforms behind "Earthquake sounds" (lib/seismo/trace.ts, /api/quake/sound). Decodes the
// data records FDSN dataselect services return: Steim-1 and Steim-2 compression (what seismic networks use) and the
// plain integer and float encodings. Each Steim record carries its last sample ("reverse integration constant"), so a
// decoded record can be checked against it (`verified`).
//
// Format: SEED Reference Manual v2.4, chapter 8 (fixed section of data header, blockettes 1000 and 1001) and
// appendix B (Steim compression).

export interface MseedRecord {
  network: string; station: string; location: string; channel: string;
  /** Time of the first sample, epoch ms (with any time correction applied). */
  start: number;
  /** Samples per second. */
  rate: number;
  samples: Int32Array | Float64Array;
  /** Steim records: the last decoded sample equals the record's reverse integration constant. Others: true. */
  verified: boolean;
}

const ENC_INT16 = 1, ENC_INT32 = 3, ENC_FLOAT32 = 4, ENC_FLOAT64 = 5, ENC_STEIM1 = 10, ENC_STEIM2 = 11;

/** Samples per second from the header's rate factor and multiplier (SEED fixed header fields 10 and 11). */
export function sampleRate(factor: number, mult: number): number {
  if (factor === 0) return 0;
  if (factor > 0 && mult > 0) return factor * mult;
  if (factor > 0 && mult < 0) return -factor / mult;
  if (factor < 0 && mult > 0) return -mult / factor;
  if (factor < 0 && mult < 0) return 1 / (factor * mult);
  return factor; // multiplier 0: treat as 1
}

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len)).trim();

/** Parses every record in a miniSEED 2 byte stream (records of any power-of-two length from blockette 1000). */
export function parseMseed(buf: ArrayBuffer | Uint8Array): MseedRecord[] {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const out: MseedRecord[] = [];
  let at = 0;
  while (at + 64 <= bytes.length) {
    const rec = parseRecord(bytes, at);
    if (!rec) break;
    if (rec.record) out.push(rec.record);
    at += rec.length;
  }
  return out;
}

function parseRecord(bytes: Uint8Array, at: number): { record: MseedRecord | null; length: number } | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset + at, bytes.length - at);
  // Header byte order: the year must be plausible (SEED allows either order; FDSN data is almost always big-endian).
  let le = false;
  const yBE = dv.getUint16(20, false);
  if (yBE < 1900 || yBE > 2100) { le = true; if (dv.getUint16(20, true) < 1900 || dv.getUint16(20, true) > 2100) return null; }
  const year = dv.getUint16(20, le), doy = dv.getUint16(22, le);
  const hour = dv.getUint8(24), min = dv.getUint8(25), sec = dv.getUint8(26), frac = dv.getUint16(28, le);
  const nsamp = dv.getUint16(30, le);
  const rate = sampleRate(dv.getInt16(32, le), dv.getInt16(34, le));
  const activity = dv.getUint8(36);
  const nBlockettes = dv.getUint8(39);
  const correction = dv.getInt32(40, le);
  const dataOffset = dv.getUint16(44, le);
  let bOff = dv.getUint16(46, le);

  let encoding = -1, dataLE = le, length = 4096, micro = 0;
  for (let i = 0; i < nBlockettes && bOff >= 48 && bOff + 4 <= dv.byteLength; i++) {
    const type = dv.getUint16(bOff, le), next = dv.getUint16(bOff + 2, le);
    if (type === 1000) {
      encoding = dv.getUint8(bOff + 4);
      dataLE = dv.getUint8(bOff + 5) === 0;
      length = 2 ** dv.getUint8(bOff + 6);
    } else if (type === 1001) {
      micro = dv.getInt8(bOff + 5);
    }
    if (!next || next <= bOff) break;
    bOff = next;
  }
  if (length < 64 || at + length > bytes.length) return null;
  const quality = String.fromCharCode(bytes[at + 6]);
  // Records that are not data records (quality not D/R/Q/M) or carry no samples are skipped.
  if (!'DRQM'.includes(quality) || nsamp === 0 || rate <= 0 || encoding < 0) return { record: null, length };

  let start = Date.UTC(year, 0, 1, hour, min, sec) + (doy - 1) * 86_400_000 + frac / 10 + micro / 1000;
  if (!(activity & 0x02) && correction) start += correction / 10;

  const data = new DataView(bytes.buffer, bytes.byteOffset + at + dataOffset, length - dataOffset);
  let samples: Int32Array | Float64Array, verified = true;
  switch (encoding) {
    case ENC_INT16: samples = Int32Array.from({ length: nsamp }, (_, i) => data.getInt16(i * 2, dataLE)); break;
    case ENC_INT32: samples = Int32Array.from({ length: nsamp }, (_, i) => data.getInt32(i * 4, dataLE)); break;
    case ENC_FLOAT32: samples = Float64Array.from({ length: nsamp }, (_, i) => data.getFloat32(i * 4, dataLE)); break;
    case ENC_FLOAT64: samples = Float64Array.from({ length: nsamp }, (_, i) => data.getFloat64(i * 8, dataLE)); break;
    case ENC_STEIM1: case ENC_STEIM2: {
      const d = decodeSteim(data, nsamp, encoding === ENC_STEIM2 ? 2 : 1, dataLE);
      samples = d.samples; verified = d.verified; break;
    }
    default: return { record: null, length };
  }
  return {
    record: { network: ascii(bytes, at + 18, 2), station: ascii(bytes, at + 8, 5), location: ascii(bytes, at + 13, 2), channel: ascii(bytes, at + 15, 3), start, rate, samples, verified },
    length,
  };
}

/** Sign-extends the low `bits` bits of `v`. */
const sx = (v: number, bits: number) => (v << (32 - bits)) >> (32 - bits);

/**
 * Steim-1 / Steim-2 decompression of `nsamp` samples from 64-byte frames. Word 0 of each frame holds sixteen 2-bit
 * codes; in the first frame, words 1 and 2 are the forward (first sample) and reverse (last sample) integration
 * constants. Differences are summed from the first sample; the first difference (relative to the previous record)
 * is not used.
 */
export function decodeSteim(data: DataView, nsamp: number, level: 1 | 2, le = false): { samples: Int32Array; verified: boolean } {
  const diffs: number[] = [];
  const frames = Math.floor(data.byteLength / 64);
  let x0 = 0, xn = 0;
  outer: for (let f = 0; f < frames; f++) {
    const base = f * 64;
    const codes = data.getUint32(base, le);
    for (let w = 1; w < 16; w++) {
      const word = data.getUint32(base + w * 4, le);
      if (f === 0 && w === 1) { x0 = word | 0; continue; }
      if (f === 0 && w === 2) { xn = word | 0; continue; }
      const c = (codes >>> (30 - 2 * w)) & 3;
      if (c === 0) continue;
      if (c === 1) { for (let k = 3; k >= 0; k--) diffs.push(sx(word >>> (k * 8), 8)); }
      else if (level === 1) {
        if (c === 2) { diffs.push(sx(word >>> 16, 16), sx(word, 16)); }
        else { diffs.push(word | 0); }
      } else {
        const dnib = word >>> 30;
        if (c === 2) {
          if (dnib === 1) diffs.push(sx(word, 30));
          else if (dnib === 2) diffs.push(sx(word >>> 15, 15), sx(word, 15));
          else if (dnib === 3) diffs.push(sx(word >>> 20, 10), sx(word >>> 10, 10), sx(word, 10));
        } else {
          if (dnib === 0) for (let k = 4; k >= 0; k--) diffs.push(sx(word >>> (k * 6), 6));
          else if (dnib === 1) for (let k = 5; k >= 0; k--) diffs.push(sx(word >>> (k * 5), 5));
          else if (dnib === 2) for (let k = 6; k >= 0; k--) diffs.push(sx(word >>> (k * 4), 4));
        }
      }
      if (diffs.length >= nsamp) break outer;
    }
  }
  const out = new Int32Array(nsamp);
  if (!nsamp) return { samples: out, verified: true };
  out[0] = x0;
  for (let i = 1; i < nsamp; i++) out[i] = (out[i - 1] + (diffs[i] ?? 0)) | 0;
  return { samples: out, verified: diffs.length >= nsamp && out[nsamp - 1] === xn };
}
