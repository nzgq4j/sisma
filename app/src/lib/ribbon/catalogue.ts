// The Smithsonian volcano catalogue and eruption history for the ribbon, downloaded at most once a day and shared by
// GET /api/science/ribbon/volcanoes and GET /api/science/ribbon/volcano-terrain (server only).
import { unstable_cache } from 'next/cache';
import { ERUPTION_URL, VOLCANO_URL, eruptionHistory, ribbonVolcanoes } from './volcanoes';

const get = (url: string) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });

export const catalogue = unstable_cache(async () => {
  const [v, e] = await Promise.all([get(VOLCANO_URL), get(ERUPTION_URL)]);
  if (!v.ok || !e.ok) throw new Error(`GVP catalogue ${v.status}/${e.status}`);
  const list = ribbonVolcanoes(await v.json(), eruptionHistory(await e.json()), new Map());
  if (!list.length) throw new Error('GVP catalogue: no volcanoes on the ribbon');
  return { retrieved: Date.now(), list };
}, ['fire-ribbon-volcanoes', 'v1'], { revalidate: 86_400 });
