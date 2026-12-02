'use client';
// The town at a position, for naming My location and a home location: GET /api/places?lat=&lon=&lang= (OpenStreetMap
// Nominatim, reverse, town level, through the server). Positions are rounded to 0.01° (about 1 km) first; answers are
// kept per rounded position and language for the session (memory) and on the device (localStorage), so a lookup runs
// once per place.
import { useEffect, useState } from 'react';
import type { PlaceHit } from '@/lib/places';

export type PlaceName = Pick<PlaceHit, 'name' | 'detail'>;
const round = (v: number) => Math.round(v * 100) / 100;
const memo = new Map<string, PlaceName | null>();
const pending = new Map<string, Promise<PlaceName | null>>();
const STORE = 'sisma.placeNames';

function stored(): Record<string, PlaceName> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, PlaceName>; } catch { return {}; }
}
function remember(key: string, v: PlaceName) {
  try {
    const all = stored(); all[key] = v;
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 30))) delete all[k]; // keep the last 30
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch { /* storage unavailable */ }
}

/** The town at a position, or null when it can't be found (offline, open sea, lookup refused). */
export function lookupPlaceName(lat: number, lon: number, lang: string): Promise<PlaceName | null> {
  const key = `${round(lat).toFixed(2)},${round(lon).toFixed(2)},${lang}`;
  if (memo.has(key)) return Promise.resolve(memo.get(key) ?? null);
  const kept = stored()[key];
  if (kept) { memo.set(key, kept); return Promise.resolve(kept); }
  const running = pending.get(key);
  if (running) return running;
  const p = fetch(`/api/places?lat=${round(lat)}&lon=${round(lon)}&lang=${lang}`)
    .then(r => (r.ok ? (r.json() as Promise<{ result?: PlaceName | null }>) : { result: null }))
    .then(j => { const v = j.result ?? null; memo.set(key, v); if (v) remember(key, v); return v; })
    .catch(() => null)
    .finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}

/** The town at a position as state: undefined while looking it up, null when not found. */
export function usePlaceName(at: { lat: number; lon: number } | null, lang: string): PlaceName | null | undefined {
  const key = at ? `${round(at.lat)},${round(at.lon)},${lang}` : '';
  const [found, setFound] = useState<{ key: string; v: PlaceName | null } | null>(null);
  useEffect(() => {
    if (!at) return;
    let alive = true;
    void lookupPlaceName(at.lat, at.lon, lang).then(v => { if (alive) setFound({ key, v }); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!at) return null;
  return found?.key === key ? found.v : undefined;
}
