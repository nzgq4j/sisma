'use client';
// Globe tab. Spec: design/SismaApp.dc.html (isGlobe block + initGlobe): +/− zoom, tap a quake for the selected-quake
// card. Filters, the Depth / Plates / Spin layers and the legend live in the pull-up filter panel; choosing a place
// or a world region there turns the globe to face it (and stops the spin unless the user turned it on). The Spin switch is on by
// default and remembered on the device once changed (sisma.globeSpin). My location (under −) turns to the device
// position and zooms in (stopping the spin for this visit only); the location chosen in Me stays as it is.
import { useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '@/i18n/I18nProvider';
import { useApp } from '@/components/AppState';
import { useQuakeData } from '@/components/QuakeData';
import { Globe, type GlobeHandle } from '@/components/Globe';
import { Legend, LocateNote, Selection, useLocateHere } from '@/components/stage/StageParts';
import { FilterPanel, LayerToggle } from '@/components/stage/FilterPanel';
import { REGION_VIEW } from '@/lib/world-regions';
import { fitArea } from '@/lib/map-fit';
import styles from '@/components/stage/stage.module.css';

const RM = '(prefers-reduced-motion: reduce)';
const subscribeRM = (cb: () => void) => { const q = matchMedia(RM); q.addEventListener('change', cb); return () => q.removeEventListener('change', cb); };

// The Spin switch as last set on this device: true / false, or null when never changed (then the default applies).
const SPIN_KEY = 'sisma.globeSpin';
const spinSubs = new Set<() => void>();
const readSpin = (): boolean | null => { try { const v = localStorage.getItem(SPIN_KEY); return v === '1' ? true : v === '0' ? false : null; } catch { return null; } };
const writeSpin = (on: boolean) => { try { localStorage.setItem(SPIN_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ } spinSubs.forEach(f => f()); };
const subscribeSpin = (cb: () => void) => { spinSubs.add(cb); return () => { spinSubs.delete(cb); }; };

export default function GlobePage() {
  const { t, m } = useT();
  const { locations, active } = useApp();
  const locate = useLocateHere();
  const device = locations.find(l => l.fromDevice) ?? null;
  const { mapList: list, loaded, worldReg, region } = useQuakeData();
  const reducedMotion = useSyncExternalStore(subscribeRM, () => matchMedia(RM).matches, () => false);
  const globe = useRef<GlobeHandle>(null);
  const [depth, setDepth] = useState(false);
  const [plates, setPlates] = useState(false);
  const savedSpin = useSyncExternalStore(subscribeSpin, readSpin, () => null);
  const [spinPref, setSpin] = useState<boolean | null>(null); // this visit only (My location stops the spin)
  // A chosen place (the Place filter) turns the globe to face its earthquakes; otherwise a chosen world region.
  const placeArea = region !== 'all' ? fitArea(list) : null;
  const regionView = placeArea ?? (worldReg ? REGION_VIEW[worldReg] ?? (worldReg === 'polar' ? { lat: -75, lon: 0 } : null) : null);
  const viewKey = placeArea ? `place:${worldReg ?? ''}|${region}` : `wr:${worldReg}`;
  // Spins by default unless the user prefers reduced motion or a region is chosen (the spin would turn it away); the
  // switch, once changed, is kept on the device and wins over the default.
  const spin = spinPref ?? savedSpin ?? (!reducedMotion && !regionView);
  const [selId, setSelId] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const sel = list.find(q => q.id === selId) ?? null;

  return (
    <div className={`${styles.stage} ${styles.globeStage}`}>
      <Globe ref={globe} quakes={list} center={locations[active]} selectedId={selId} onSelect={q => { setSelId(q?.id ?? null); setSheet(false); }}
        depthMode={depth} plates={plates} spin={spin} label={t('count', { n: list.length })}
        focus={regionView ? { key: viewKey, lat: regionView.lat, lon: regionView.lon } : null} here={device} />
      <div className={styles.zoomPill} data-map-overlay="">
        <button type="button" onClick={() => globe.current?.zoomBy(1.6)} aria-label={m.dash.zoom_in} title={m.dash.zoom_in}><span className="ms">add</span></button>
        <hr />
        <button type="button" onClick={() => globe.current?.zoomBy(1 / 1.6)} aria-label={m.dash.zoom_out} title={m.dash.zoom_out}><span className="ms">remove</span></button>
        <hr />
        {/* Turns to the device position and zooms in; the spin stops so it stays in view. */}
        <button type="button" aria-label={m.acct.my_location} title={m.acct.my_location} aria-busy={locate.busy}
          onClick={async () => { const p = await locate.go(); if (p) { setSpin(false); globe.current?.flyTo(p.lat, p.lon); } }}>
          <span className="ms">my_location</span>
        </button>
      </div>
      <LocateNote note={locate.note} onClose={locate.dismiss} />
      {!loaded && <div className={styles.loading}>{m.dash.loading}</div>}
      {sel ? <Selection q={sel} open={sheet} setOpen={setSheet} onClear={() => setSelId(null)} /> : (
        <FilterPanel legend={<Legend depth={depth} plain />}
          layers={<>
            <LayerToggle on={depth} onChange={setDepth} icon="layers" label={t('depth_view')} />
            <LayerToggle on={plates} onChange={setPlates} icon="texture" label={t('plates')} />
            <LayerToggle on={spin} onChange={v => { setSpin(v); writeSpin(v); }} icon="3d_rotation" label={t('spin')} />
          </>}
          hint={<>{t('map_hint')}{plates && <><br />Plates: PB2002, Bird (2003)</>}</>} />
      )}
    </div>
  );
}
