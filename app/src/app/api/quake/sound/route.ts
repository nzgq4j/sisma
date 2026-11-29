import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { parseMseed } from '@/lib/seismo/mseed';
import { joinRecords, SPEEDUP, toSound, type Sound } from '@/lib/seismo/trace';
import {
  channelQuery, dataQuery, MIN_COVERAGE, networkPage, networkQuery, parseChannels, pickChannels, stationQuery, textField, windowFor,
} from '@/lib/seismo/fdsn';

// GET /api/quake/sound?lat=&lon=&time=<epoch ms>&mag= → a recording of the earthquake from the nearest open
// seismometer that has one (EarthScope FDSN services, lib/seismo/fdsn.ts), decoded and filtered for listening sped up
// SPEEDUP× (lib/seismo/trace.ts), with the station and network to credit. Results are cached: a recording for a month,
// "none yet" for ten minutes while the earthquake is less than a day old (stations can deliver data late). With
// meta=1 the samples are left out (their counts instead), for checking the service.
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface SoundResponse {
  ok: true;
  station: { net: string; sta: string; loc: string; cha: string; site: string | null; lat: number; lon: number; distanceKm: number };
  network: { code: string; name: string | null; page: string };
  origin: number; from: number; to: number; coverage: number; speedup: number;
  /** Records decoded, and how many passed the Steim integrity check. */
  records: number; verified: number;
  sound: Sound;
}
export type SoundResult = SoundResponse | { ok: false; reason: 'none' | 'too_soon' };

const TIMEOUT = 20_000;
const get = (url: string) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT), headers: { 'user-agent': 'sisma.io earthquake sounds' } });

async function findSound(lat: number, lon: number, origin: number, mag: number): Promise<SoundResult> {
  const r = await get(channelQuery(lat, lon, mag, origin));
  if (r.status === 204 || r.status === 404) return { ok: false, reason: 'none' };
  if (!r.ok) throw new Error(`station service ${r.status}`);
  const candidates = pickChannels(parseChannels(await r.text(), lat, lon));
  for (const c of candidates) {
    const { from, to } = windowFor(origin, c.distanceKm, mag);
    if (to > Date.now()) return { ok: false, reason: 'too_soon' };
    const d = await get(dataQuery(c, from, to)).catch(() => null);
    if (!d || !d.ok || d.status === 204) continue;
    const records = parseMseed(new Uint8Array(await d.arrayBuffer())).filter(x => x.channel === c.cha && x.station === c.sta);
    const trace = joinRecords(records, from, to);
    if (!trace || trace.coverage < MIN_COVERAGE) continue;
    const [site, name] = await Promise.all([
      get(stationQuery(c)).then(x => (x.ok ? x.text() : '')).then(t => textField(t, 5)).catch(() => null),
      get(networkQuery(c.net)).then(x => (x.ok ? x.text() : '')).then(t => textField(t, 1)).catch(() => null),
    ]);
    return {
      ok: true,
      station: { net: c.net, sta: c.sta, loc: c.loc, cha: c.cha, site, lat: c.lat, lon: c.lon, distanceKm: Math.round(c.distanceKm) },
      network: { code: c.net, name, page: networkPage(c.net) },
      origin, from, to, coverage: Math.round(trace.coverage * 1000) / 1000, speedup: SPEEDUP,
      records: records.length, verified: records.filter(x => x.verified).length,
      sound: toSound(trace),
    };
  }
  return { ok: false, reason: 'none' };
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const lat = Number(q.get('lat')), lon = Number(q.get('lon')), time = Number(q.get('time')), mag = Number(q.get('mag'));
  if (![lat, lon, time, mag].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || mag < 0 || mag > 10
    || time < Date.UTC(1990, 0, 1) || time > Date.now() + 60_000) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  // The cache key uses rounded values, so the same earthquake from different feeds shares one entry.
  const key = [lat.toFixed(2), lon.toFixed(2), String(Math.round(time / 1000)), mag.toFixed(1)];
  const age = Date.now() - time;
  try {
    const result = await unstable_cache(() => findSound(lat, lon, time, mag), ['quake-sound', ...key, 'v1'], { revalidate: age > 86_400_000 ? 30 * 86_400 : 600 })();
    // A "not yet" or "none" for a recent earthquake is kept briefly, so a later try can find data.
    const maxAge = result.ok ? 30 * 86_400 : age > 86_400_000 ? 86_400 : 600;
    // meta=1: everything but the samples and envelope (their sizes instead), for checks and monitoring.
    const body = q.get('meta') === '1' && result.ok
      ? { ...result, sound: { start: result.sound.start, rate: result.sound.rate, peakCounts: result.sound.peakCounts, samples: Buffer.from(result.sound.pcm, 'base64').length / 2, envelopePoints: result.sound.envelope.length } }
      : result;
    return NextResponse.json(body, { headers: { 'cache-control': `public, max-age=300, s-maxage=${maxAge}` } });
  } catch {
    return NextResponse.json({ error: 'unavailable' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
}
