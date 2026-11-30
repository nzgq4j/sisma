import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { planForRequest } from '@/lib/auth';
import { catalogue } from '@/lib/ribbon/catalogue';
import { NOTICE, readPatch, type TerrainPatch } from '@/lib/ribbon/volcano-terrain';

// GET /api/science/ribbon/volcano-terrain?n=<volcano number> → the Copernicus DEM around one of the ribbon's volcanoes
// (sisma+ only; plan checked here), for its 3D terrain view. The position comes from the Smithsonian catalogue, never
// from the request. Read from the public tiles on AWS (lib/ribbon/volcano-terrain.ts) and kept for 30 days: the DEM
// does not change.
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface VolcanoTerrainResponse extends TerrainPatch { n: number; name: string; lat: number; lon: number; elevation: number | null; notices: string[] }

const load = unstable_cache(async (lat: number, lon: number) => readPatch(lat, lon), ['fire-ribbon-volcano-terrain', 'v1'], { revalidate: 30 * 86_400 });

export async function GET(req: NextRequest) {
  if ((await planForRequest(req)) !== 'plus') return NextResponse.json({ error: 'plus_required' }, { status: 403 });
  const n = Number(req.nextUrl.searchParams.get('n'));
  if (!Number.isInteger(n) || n <= 0) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const cat = await catalogue().catch(e => { console.error('volcano terrain: catalogue', e); return null; });
  if (!cat) return NextResponse.json({ error: 'unavailable' }, { status: 502 });
  const v = cat.list.find(x => x.n === n);
  if (!v) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const patch = await load(v.lat, v.lon).catch(e => { console.error('volcano terrain', n, e); return null; });
  if (!patch) return NextResponse.json({ error: 'unavailable' }, { status: 502 });
  const body: VolcanoTerrainResponse = { ...patch, n, name: v.name, lat: v.lat, lon: v.lon, elevation: v.elevation, notices: patch.datasets.map(d => NOTICE[d]) };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'private, max-age=86400' } });
}
