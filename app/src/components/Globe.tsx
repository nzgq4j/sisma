'use client';
// 3D globe (design: initGlobe). Canvas d3.geoOrthographic; d3-zoom drives drag-rotate and pinch/wheel zoom
// (from 0.8× out to web-map zoom MAX_ZOOM, close enough to tell apart earthquakes a few kilometres apart; scale changes
// only zoom, pans only rotate; finer 1:50m coastlines from web-map zoom DETAIL_FROM, and 1:10m from FINE_FROM, fetched
// in cells for the area in view, lib/land-cells.ts); auto-spin 0.12°/frame ÷ zoom; Depth mode draws radial
// lines scaled 1 − depth/700 × 0.4 coloured by depthColor; plate boundaries. Events use the same markers as the 2D
// maps, in the style chosen in Me → Map markers (lib/pin.ts, lib/marker-sprite.ts): numbered pins or circles sized by
// magnitude, magnitude colour (Depth mode: depth colour); a tap picks the nearest marker. Zoomed in, city names as on
// the map (lib/cities.ts), on the side facing the viewer and clear of the markers.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { geoDistance, geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, zoomTransform, type ZoomBehavior } from 'd3-zoom';
import { depthColor, depthInk, magIndex } from '@/lib/theme';
import { dotRadius, markerHit } from '@/lib/pin';
import { tsunamiTone } from '@/lib/tsunami/view';
import { markerSprite, stampSprite } from '@/lib/marker-sprite';
import { useMarkerStyle } from '@/components/MarkerStyle';
import { LAND, SPHERE, useDetailedWorld, useLakes, usePlates } from '@/lib/world';
import { kForWebZoom } from '@/lib/tiles';
import { landInView } from '@/lib/land-cells';
import type { Quake } from '@/lib/quakes/types';
import { useT } from '@/i18n/I18nProvider';
import { CITIES_FROM, placeLabels, type Box, type City } from '@/lib/cities';
import { loadCities, overlayBoxes } from '@/lib/use-cities';

export interface GlobeHandle {
  zoomBy: (f: number) => void;
  /** Turns to face this point and zooms in to LOCATE_K (the "My location" button). */
  flyTo: (lat: number, lon: number) => void;
}
interface Props {
  quakes: Quake[]; center: { lat: number; lon: number }; selectedId: string | null; onSelect: (q: Quake | null) => void;
  depthMode: boolean; plates: boolean; spin: boolean; label: string;
  /** Turns the globe to face this point (e.g. a chosen world region) whenever `key` changes. */
  focus?: { key: string; lat: number; lon: number } | null;
  /** The device position, marked with a ring when it differs from `center` (the location chosen in Me). */
  here?: { lat: number; lon: number } | null;
}
/** How long (ms) the turn to a new focus takes. */
const TURN_MS = 700;
/** Web-map zoom from which the globe draws the finer 1:50m coastlines (the 1:110m ones look coarse closer in). */
const DETAIL_FROM = 4;
/** Web-map zoom from which the globe draws Natural Earth 1:10m land, the finest outline it has. */
const FINE_FROM = 6;
/** Deepest web-map zoom: about 40 m per pixel, so events a kilometre apart are a marker's width apart. */
const MAX_ZOOM = 12;
/** Zoom reached by flyTo (about 30° of the globe across the view). */
const LOCATE_K = 4;

const GRATICULE = geoGraticule10();
// Remember the view between visits to the tab, like the design (globeRot / globeK).
const memo: { rot: [number, number, number] | null; k: number } = { rot: null, k: 1 };

function readTheme() {
  const cs = getComputedStyle(document.documentElement), v = (n: string) => cs.getPropertyValue(n).trim();
  return { sea: v('--map-sea'), land: v('--map-land'), line: v('--map-line'), grat: v('--map-grat'), plate: v('--map-plate'), glow: v('--map-glow'), ink: v('--ink'), violet: v('--violet'),
    // Marker colours by magnitude band, following light/dark mode (globals.css --mag-0 … --mag-5).
    mags: [0, 1, 2, 3, 4, 5].map(i => v(`--mag-${i}`)), magInks: [0, 1, 2, 3, 4, 5].map(i => v(`--mag-ink-${i}`)),
    surface: v('--surface'), font: getComputedStyle(document.body).fontFamily, label: v('--map-label'), halo: v('--map-label-halo'),
    tsu: { warning: v('--tsu-warning'), threat: v('--tsu-threat'), watch: v('--tsu-watch'), ink: v('--tsu-ink') } };
}

export const Globe = forwardRef<GlobeHandle, Props>(function Globe(props, ref) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  const { locale } = useT();
  const localeRef = useRef(locale);
  const markerStyle = useMarkerStyle();
  const styleRef = useRef(markerStyle);
  const sorted = useRef<{ src: Quake[] | null; list: Quake[] }>({ src: null, list: [] });
  const plateData = usePlates(props.plates);
  const platesRef = useRef(plateData);
  const lakeData = useLakes();
  const lakesRef = useRef(lakeData);
  const zoomRef = useRef<{ z: ZoomBehavior<HTMLCanvasElement, unknown>; el: HTMLCanvasElement } | null>(null);
  // Finer coastlines, loaded the first time the globe is zoomed in far enough.
  const [deep, setDeep] = useState(false);
  const detail = useDetailedWorld(deep);
  const detailRef = useRef(detail);
  const setDeepRef = useRef(setDeep);
  useEffect(() => {
    live.current = props; localeRef.current = locale; platesRef.current = plateData; lakesRef.current = lakeData; styleRef.current = markerStyle;
    detailRef.current = detail;
    // Ascending magnitude so the strongest events are drawn last (on top); recomputed only when the data changes.
    if (sorted.current.src !== props.quakes) sorted.current = { src: props.quakes, list: [...props.quakes].sort((a, b) => a.mag - b.mag) };
  });

  useImperativeHandle(ref, () => ({
    zoomBy: f => { const h = zoomRef.current; if (h) select(h.el).call(h.z.scaleBy, f); },
    flyTo: (lat, lon) => { flyRef.current = { lat, lon }; },
  }), []);
  const flyRef = useRef<{ lat: number; lon: number } | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current, cv = canvasRef.current; if (!wrap || !cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    let W = 0, H = 0, R = 1, cx = 0, cy = 0, raf = 0, frameNo = 0;
    let kMax = 10, zb: ZoomBehavior<HTMLCanvasElement, unknown> | null = null, deepAsked = false;
    let theme = readTheme();
    const { center } = live.current;
    const proj = geoOrthographic().clipAngle(90).precision(0.6)
      .rotate(memo.rot ?? [-center.lon, -Math.max(-40, Math.min(40, center.lat)) * 0.7, 0]);
    const path = geoPath(proj, ctx);
    const st = { drag: false, moved: false, px: 0, py: 0, pk: memo.k, pts: [] as [number, number, Quake][],
      focusKey: null as string | null,
      turn: null as { from: [number, number]; to: [number, number]; t0: number; k?: [number, number] } | null };
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    // City names: the data is fetched the first time the globe is zoomed in far enough; widths are measured once each.
    let cities: City[] | null = null, citiesAsked = false;
    const widths = new Map<string, number>();
    let overlays: Box[] = [];

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      W = wrap.clientWidth; H = wrap.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = W / 2; cy = H / 2 - 6; R = Math.max(60, Math.min(W * 0.45, (H - 140) / 2));
      // Deepest zoom, as a web-map zoom; the scale it needs depends on the globe's size on screen.
      kMax = kForWebZoom(R, MAX_ZOOM);
      if (memo.k > kMax) memo.k = kMax;
      zb?.scaleExtent([0.8, kMax]);
      proj.translate([cx, cy]).scale(R * memo.k);
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(wrap);

    // Nearest marker (pin head, or circle centre) within reach of a fingertip.
    const hit = (x: number, y: number, touch: boolean) => {
      let best: Quake | null = null, bd = Infinity;
      for (const [px, py, q] of st.pts) {
        const { dy, reach } = markerHit(styleRef.current, q.mag, touch), d = (px - x) ** 2 + (py + dy - y) ** 2;
        if (d <= reach * reach && d < bd) { bd = d; best = q; }
      }
      return best;
    };
    const pick = (x: number, y: number, touch: boolean) => live.current.onSelect(hit(x, y, touch));

    // Mouse cursor: an arrow over the globe, a pointer over a marker, a closed hand while dragging. Re-checked every
    // frame (the spin moves markers under a still mouse).
    let mouse: { x: number; y: number } | null = null, cursor = '';
    const setCursor = (c: string) => { if (c !== cursor) { cursor = c; cv.style.cursor = c; } };
    const hover = () => { if (!st.drag) setCursor(mouse && hit(mouse.x, mouse.y, false) ? 'pointer' : 'default'); };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const b = cv.getBoundingClientRect(); mouse = { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const onLeave = () => { mouse = null; };

    const z = zoom<HTMLCanvasElement, unknown>().scaleExtent([0.8, kMax])
      .on('start', e => {
        st.drag = true; st.moved = false; st.turn = null;
        if ((e.sourceEvent as Event | null)?.type === 'mousedown') setCursor('grabbing');
      })
      .on('zoom', e => {
        const tr = e.transform, dx = tr.x - st.px, dy = tr.y - st.py, scaled = Math.abs(tr.k / st.pk - 1) > 1e-4;
        st.px = tr.x; st.py = tr.y; st.pk = tr.k;
        if (scaled) { proj.scale(R * tr.k); memo.k = tr.k; st.moved = true; }
        else if (dx || dy) {
          st.moved = true;
          const r = proj.rotate(), f = 70 / proj.scale();
          proj.rotate([r[0] + dx * f, Math.max(-85, Math.min(85, r[1] - dy * f)), 0]);
        }
      })
      .on('end', () => { st.drag = false; hover(); });

    // Taps and clicks select the nearest marker. Detected with pointer events rather than the zoom gesture's end:
    // a touchend carries no coordinates, and the slightest mouse jitter registers as a drag.
    let down: { x: number; y: number; t: number; id: number } | null = null;
    const onDown = (e: PointerEvent) => { if (e.isPrimary) down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId }; };
    const onUp = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || e.timeStamp - d.t > 500) return;
      const b = cv.getBoundingClientRect();
      pick(e.clientX - b.left, e.clientY - b.top, e.pointerType !== 'mouse');
    };
    const onCancel = () => { down = null; };
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onCancel);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerleave', onLeave);
    // Double tap (or double click): turn the tapped point to the centre and double the zoom; Shift + double click halves
    // it. d3-zoom routes a touch double tap here too, and cancels the browser's own double click. Off the globe, it
    // only zooms. Uses the same smooth turn as "My location" (instant with reduced motion).
    const onDouble = (e: MouseEvent | TouchEvent) => {
      e.preventDefault(); e.stopImmediatePropagation();
      const at = 'changedTouches' in e ? e.changedTouches[0] : e;
      if (!at) return;
      const b = cv.getBoundingClientRect(), x = at.clientX - b.left, y = at.clientY - b.top;
      const r = proj.rotate(), k1 = Math.max(0.8, Math.min(kMax, memo.k * ('shiftKey' in e && e.shiftKey ? 0.5 : 2)));
      const [tx, ty] = proj.translate(), ll = Math.hypot(x - tx, y - ty) < proj.scale() ? proj.invert?.([x, y]) : null;
      const to: [number, number] = ll ? [-ll[0], -Math.max(-85, Math.min(85, ll[1]))] : [r[0], r[1]];
      to[0] = r[0] + ((((to[0] - r[0]) % 360) + 540) % 360) - 180; // the short way round
      st.turn = { from: [r[0], r[1]], to, t0: reduced() ? -Infinity : performance.now(), k: [memo.k, k1] };
    };
    const sel = select(cv).call(z).on('dblclick.zoom', onDouble).call(z.transform, zoomIdentity.scale(memo.k));
    st.px = 0; st.py = 0; st.pk = memo.k;
    zoomRef.current = { z, el: cv };
    zb = z;

    const frame = () => {
      const p = live.current;
      if (++frameNo % 30 === 0) theme = readTheme();
      const fk = p.focus?.key ?? null;
      if (fk !== st.focusKey) {
        st.focusKey = fk;
        if (p.focus) {
          const r = proj.rotate(), to: [number, number] = [-p.focus.lon, -Math.max(-60, Math.min(60, p.focus.lat))];
          to[0] = r[0] + ((((to[0] - r[0]) % 360) + 540) % 360) - 180; // the short way round
          st.turn = { from: [r[0], r[1]], to, t0: performance.now() };
        }
      }
      const fly = flyRef.current;
      if (fly) {
        flyRef.current = null;
        const r = proj.rotate(), to: [number, number] = [-fly.lon, -Math.max(-85, Math.min(85, fly.lat))];
        to[0] = r[0] + ((((to[0] - r[0]) % 360) + 540) % 360) - 180; // the short way round
        st.turn = { from: [r[0], r[1]], to, t0: reduced() ? -Infinity : performance.now(), k: [memo.k, Math.min(kMax, Math.max(memo.k, LOCATE_K))] };
      }
      if (st.turn) {
        const { from, to, t0, k: zk } = st.turn, u = Math.min(1, (performance.now() - t0) / TURN_MS), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        proj.rotate([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e, 0]);
        if (zk) { memo.k = zk[0] * (zk[1] / zk[0]) ** e; proj.scale(R * memo.k); }
        if (u >= 1) {
          st.turn = null;
          // Hand the new zoom to d3-zoom, so pinch and the +/− buttons carry on from it.
          if (zk) { const cur = zoomTransform(cv); select(cv).call(z.transform, zoomIdentity.translate(cur.x, cur.y).scale(zk[1])); }
        }
      } else if (p.spin && !st.drag) { const r = proj.rotate(); proj.rotate([r[0] + 0.12 / memo.k, r[1], 0]); }
      memo.rot = proj.rotate();
      ctx.clearRect(0, 0, W, H);
      const Rs = proj.scale(), grd = ctx.createRadialGradient(cx, cy, Rs * 0.92, cx, cy, Rs * 1.3);
      grd.addColorStop(0, theme.glow); grd.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
      ctx.beginPath(); path(SPHERE); ctx.fillStyle = theme.sea; ctx.fill();
      ctx.beginPath(); path(GRATICULE); ctx.strokeStyle = theme.grat; ctx.lineWidth = 0.7; ctx.stroke();
      // Land: the 1:110m outline, the finer 1:50m coastline once zoomed in (fetched the first time it is needed), and
      // closer still the 1:10m land of the cells in view, once they have all arrived.
      const zwLand = Math.log2((2 * Math.PI * Rs) / 256), fine = detailRef.current;
      if (zwLand >= DETAIL_FROM - 0.5 && !deepAsked) { deepAsked = true; setDeepRef.current(true); }
      const rv = proj.rotate();
      const ten = zwLand >= FINE_FROM - 0.5
        ? landInView([-rv[0], -rv[1]], Math.asin(Math.min(1, Math.hypot(W, H) / 2 / Rs))) : null;
      if (ten?.ready && zwLand >= FINE_FROM) {
        ctx.beginPath(); for (const c of ten.cells) path(c.land); ctx.fillStyle = theme.land; ctx.fill();
        ctx.beginPath(); for (const c of ten.cells) path(c.coast); ctx.strokeStyle = theme.line; ctx.lineWidth = 0.6; ctx.stroke();
      } else if (fine && zwLand >= DETAIL_FROM) {
        ctx.beginPath(); path(fine.countries); ctx.fillStyle = theme.land; ctx.fill();
        ctx.beginPath(); path(fine.coast); ctx.strokeStyle = theme.line; ctx.lineWidth = 0.6; ctx.stroke();
      } else {
        ctx.beginPath(); path(LAND); ctx.fillStyle = theme.land; ctx.fill(); ctx.strokeStyle = theme.line; ctx.lineWidth = 0.6; ctx.stroke();
      }
      const lakes = lakesRef.current;
      if (lakes) { ctx.beginPath(); path(lakes); ctx.fillStyle = theme.sea; ctx.fill(); ctx.strokeStyle = theme.line; ctx.lineWidth = 0.5; ctx.stroke(); }
      const plates = platesRef.current;
      if (p.plates && plates) { ctx.beginPath(); path(plates); ctx.strokeStyle = theme.plate; ctx.globalAlpha = 0.65; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }

      const r = proj.rotate(), c: [number, number] = [-r[0], -r[1]], pts: [number, number, Quake][] = [];
      let selPt: [number, number, Quake] | null = null;
      const look = (q: Quake) => p.depthMode
        ? { fill: depthColor(q.depthKm), ink: depthInk(q.depthKm) }
        : { fill: theme.mags[magIndex(q.mag)], ink: theme.magInks[magIndex(q.mag)] };
      const stamp = (x: number, y: number, q: Quake, selected: boolean) => {
        const { fill, ink } = look(q), tone = tsunamiTone(q.tsunamiAlert);
        stampSprite(ctx, markerSprite({ style: styleRef.current, mag: q.mag, fill, ink, edge: theme.surface, font: theme.font,
          outline: selected ? theme.ink : null, scale: selected ? 1.15 : 1, badge: tone ? { fill: theme.tsu[tone], ink: theme.tsu.ink } : null }), x, y);
      };
      for (const q of sorted.current.list) {
        if (geoDistance([q.lon, q.lat], c) > 1.55) continue;
        const xy = proj([q.lon, q.lat]); if (!xy) continue;
        let [x, y] = xy;
        if (p.depthMode) {
          const f = 1 - (Math.min(q.depthKm, 700) / 700) * 0.4, xi = cx + (x - cx) * f, yi = cy + (y - cy) * f;
          ctx.strokeStyle = depthColor(q.depthKm); ctx.globalAlpha = 0.55; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(xi, yi); ctx.stroke(); ctx.globalAlpha = 1;
          x = xi; y = yi;
        }
        if (q.id === p.selectedId) selPt = [x, y, q]; else stamp(x, y, q, false);
        pts.push([x, y, q]);
      }
      // The selected event on top, larger, with an ink outline (as on the 2D maps).
      if (selPt) stamp(selPt[0], selPt[1], selPt[2], true);
      const L = p.center;
      // City names, as on the map from the same zoom: the globe's scale at the centre of the view gives the web-map
      // zoom. Only places well inside the visible side, clear of the markers and the location dots.
      const zw = Math.log2((2 * Math.PI * Rs) / 256);
      if (zw >= CITIES_FROM - 0.5 && !citiesAsked) { citiesAsked = true; void loadCities().then(d => { cities = d; }); }
      if (cities && zw >= CITIES_FROM) {
        // The zoom buttons beside the globe (data-map-overlay in the page), measured now and then.
        if (frameNo % 20 === 1 || !overlays.length) overlays = overlayBoxes(wrap.parentElement, cv);
        const blocked: Box[] = [...overlays, ...pts.map(([x, y, q]) => styleRef.current === 'pins' ? [x - 16, y - 40, x + 16, y + 8] as Box
          : [x - dotRadius(q.mag) - 4, y - dotRadius(q.mag) - 4, x + dotRadius(q.mag) + 4, y + dotRadius(q.mag) + 4] as Box)];
        for (const D of [L, p.here]) {
          const xy = D && geoDistance([D.lon, D.lat], c) < 1.55 ? proj([D.lon, D.lat]) : null;
          if (xy) blocked.push([xy[0] - 14, xy[1] - 14, xy[0] + 14, xy[1] + 14]);
        }
        const at = (ct: City) => {
          if (geoDistance([ct.lon, ct.lat], c) > 1.35) return null; // away from the rim, where names would crowd
          const xy = proj([ct.lon, ct.lat]); return xy ? { x: xy[0], y: xy[1] } : null;
        };
        ctx.font = `600 11px ${theme.font}`; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        const measure = (t: string) => { let w = widths.get(t); if (w == null) { w = ctx.measureText(t).width; widths.set(t, w); } return w; };
        for (const l of placeLabels(cities, zw, localeRef.current, at, measure, { w: W, h: H }, undefined, blocked)) {
          ctx.beginPath(); ctx.arc(l.x, l.y, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = theme.label; ctx.strokeStyle = theme.halo; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke();
          ctx.textAlign = l.w >= 0 ? 'left' : 'right';
          const tx = l.w >= 0 ? l.x + 6 : l.x - 6;
          ctx.lineWidth = 3; ctx.strokeText(l.text, tx, l.y); ctx.fillText(l.text, tx, l.y);
        }
        ctx.textAlign = 'left';
      }
      if (geoDistance([L.lon, L.lat], c) < 1.55) {
        const xy = proj([L.lon, L.lat]);
        if (xy) {
          ctx.fillStyle = theme.violet; ctx.globalAlpha = 0.22; ctx.beginPath(); ctx.arc(xy[0], xy[1], 12, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(xy[0], xy[1], 5, 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        }
      }
      // The device position when another location is chosen in Me: the same dot with a ring round it (as on the map).
      const D = p.here;
      if (D && Math.hypot(D.lat - L.lat, D.lon - L.lon) > 0.001 && geoDistance([D.lon, D.lat], c) < 1.55) {
        const xy = proj([D.lon, D.lat]);
        if (xy) {
          ctx.fillStyle = theme.violet; ctx.globalAlpha = 0.22; ctx.beginPath(); ctx.arc(xy[0], xy[1], 13, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(xy[0], xy[1], 8.5, 0, 7); ctx.strokeStyle = theme.violet; ctx.lineWidth = 2; ctx.stroke();
          ctx.beginPath(); ctx.arc(xy[0], xy[1], 4.2, 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
      st.pts = pts;
      hover();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); sel.on('.zoom', null); zoomRef.current = null;
      cv.removeEventListener('pointerdown', onDown); cv.removeEventListener('pointerup', onUp); cv.removeEventListener('pointercancel', onCancel);
      cv.removeEventListener('pointermove', onMove); cv.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div ref={wrapRef} style={{ position: 'absolute', inset: 0 }}>
      <canvas ref={canvasRef} role="img" aria-label={props.label} style={{ display: 'block', touchAction: 'none', cursor: 'default' }} />
    </div>
  );
});
