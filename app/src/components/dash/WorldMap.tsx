'use client';
// 2D world map shared by the Map tab and the desktop dashboard.
// Map tab (design drawMap): Mercator rotated to the user's longitude, scale (H/2)/1.9, zoom 1–40, endless horizontal
// scrolling (the world is drawn up to three times side by side and the pan is wrapped by one world-width), user pin,
// optional plate boundaries, tap empty map to deselect. The dashboard uses the same wrapping Mercator.
// Equal Earth (zoom 1–12, fixed frame) remains available as a projection option.
// Events are drop pins of one size (drawn in screen pixels), filled by magnitude band (--mag-N: MAG_SCALE in dark
// mode, the stronger MAG_MARKER_LIGHT in light mode) with the magnitude written in the head; a tap picks the nearest.
// Mercator zooms on to street level: from web zoom 6.5–7.5 (about 300 km across a phone) OpenStreetMap tiles fade in
// over the app's outlines (lib/tiles.ts), with the required credit; darkened by a filter in dark mode.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { geoEqualEarth, geoGraticule10, geoMercator, geoPath, type GeoProjection } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, zoomTransform, type ZoomBehavior } from 'd3-zoom';
import { TILE_MAX_ZOOM, kForWebZoom, osmTileUrl, tileOpacity, visibleTiles, webZoom } from '@/lib/tiles';
import { useTheme } from '@/components/Theme';
import { BADGE_R, PIN_FONT_PX, PIN_HEAD, PIN_PATH, PIN_R, PIN_TEXT_DY, WAVE_PATH, badgeAt, dotRadius, markerHit, pinLabel } from '@/lib/pin';
import { tsunamiTone, toneVar } from '@/lib/tsunami/view';
import { markerSprite, stampSprite } from '@/lib/marker-sprite';
import { useMarkerStyle } from '@/components/MarkerStyle';
import { magIndex, magInkVar, magVar } from '@/lib/theme';
import { FELT_CELL_DEG, feltColor, type FeltGridCell } from '@/lib/felt-grid';
import { useT } from '@/i18n/I18nProvider';
import { timeAgo } from '@/components/QuakeRow';
import { BORDERS, COUNTRIES, SPHERE, useDetailedWorld, useLakes, usePlates } from '@/lib/world';
import { CITIES_FROM, placeLabels, type Box, type City } from '@/lib/cities';
import { overlayBoxes, useCities } from '@/lib/use-cities';
import type { Quake } from '@/lib/quakes/types';
import { useDistance } from '@/components/Units';
import styles from './dash.module.css';

const GRATICULE = geoGraticule10();
/** "My location": degrees of longitude across the shorter side of the view (~330 km), and the glide's length (ms). */
const LOCATE_SPAN = 3;
const LOCATE_MS = 900;

// Event markers (lib/pin.ts, shared with the globe), in the style chosen in Me → Map markers: numbered pins of one
// size (fill = magnitude band, number = magnitude, tip on the epicentre) or circles sized and filled by magnitude.
// All events are stamped onto one canvas (lib/marker-sprite.ts); only the selected / focused marker is SVG on top.

/** The selected or focused marker, drawn above the canvas with an ink outline. */
function Marker({ q, x, y, style, scale, focus = false }: { q: Quake; x: number; y: number; style: 'pins' | 'circles'; scale: number; focus?: boolean }) {
  if (style === 'circles') {
    const r = dotRadius(q.mag), c = magVar(q.mag);
    return (
      <g>
        {focus && <circle cx={x} cy={y} r={r + 4} fill="none" stroke={c} strokeWidth={3} className={styles.focusPulse} />}
        <circle cx={x} cy={y} r={r} fill={c} fillOpacity={0.92} stroke="var(--surface)" strokeWidth={1} />
        <circle cx={x} cy={y} r={r + 4} fill="none" stroke="var(--ink)" strokeWidth={2.4} />
        <TsunamiBadge q={q} x={x} y={y} style="circles" />
      </g>
    );
  }
  return (
    <g>
      {focus && <circle cx={x} cy={y} r={8} fill="none" stroke={magVar(q.mag)} strokeWidth={3} className={styles.focusPulse} />}
      <Pin q={q} x={x} y={y} scale={scale} />
      <path d={PIN_PATH} transform={`translate(${x},${y}) scale(${scale})`} fill="none" stroke="var(--ink)" strokeWidth={focus ? 1.8 : 2} strokeLinejoin="round" />
      <TsunamiBadge q={q} x={x} y={y} style="pins" scale={scale} />
    </g>
  );
}

/** Official tsunami badge on the selected / focused marker (the canvas markers draw the same in lib/marker-sprite.ts). */
function TsunamiBadge({ q, x, y, style, scale = 1 }: { q: Quake; x: number; y: number; style: 'pins' | 'circles'; scale?: number }) {
  const tone = tsunamiTone(q.tsunamiAlert);
  if (!tone) return null;
  const at = badgeAt(style, q.mag);
  return (
    <g transform={`translate(${x},${y}) scale(${scale}) translate(${at.x},${at.y})`} aria-hidden="true">
      <circle r={BADGE_R} fill={toneVar(tone)} stroke="var(--surface)" strokeWidth={1.5} />
      <path d={WAVE_PATH} fill="none" stroke="var(--tsu-ink)" strokeWidth={1.3} strokeLinecap="round" />
    </g>
  );
}

function Pin({ q, x, y, faded = false, scale = 1 }: { q: Quake; x: number; y: number; faded?: boolean; scale?: number }) {
  return (
    <g transform={`translate(${x},${y})${scale !== 1 ? ` scale(${scale})` : ''}`} opacity={faded ? 0.3 : 1}>
      <path d={PIN_PATH} fill={magVar(q.mag)} stroke="var(--surface)" strokeWidth={1.5} strokeLinejoin="round" />
      <text y={-PIN_HEAD + PIN_TEXT_DY} textAnchor="middle" fontSize={PIN_FONT_PX} fontWeight={800} fill={magInkVar(q.mag)} style={{ fontVariantNumeric: 'tabular-nums' }}>
        {pinLabel(q.mag)}
      </text>
    </g>
  );
}

// Street-level detail (OpenStreetMap standard tiles) over the app's own outlines once zoomed in far enough.
// NEXT_PUBLIC_STREET_TILES=off turns it off (e.g. if the tile servers ask us to reduce use); the map then keeps
// its previous maximum zoom. OSM tile policy: https://operations.osmfoundation.org/policies/tiles/
const STREET_TILES = process.env.NEXT_PUBLIC_STREET_TILES !== 'off';
/** From this web zoom the outlines under the tiles are no longer drawn (they only show through while tiles load). */
const HIDE_OUTLINES_FROM = 10;
const MAX_K_OUTLINES = 40;

/** Resolved light/dark (Appearance setting, or the system when set to System). */
function useDark() {
  const pref = useTheme();
  const [sys, setSys] = useState(false);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setSys(mq.matches);
    on(); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return pref === 'dark' || (pref === 'system' && sys);
}

/** Zoom target. `span` (degrees of longitude across the shorter side of the view) sets the zoom; `zoom` is a fixed
 *  factor used when no span is given. `y` places the point at that fraction of the height (0.5 = centre). */
/** span: degrees of longitude across the shorter side; spanX / spanY: an area to fit, degrees of longitude across the
 *  width and Mercator degrees across the height (whichever is tighter wins). */
export interface MapFocus { key: string; lat: number; lon: number; zoom?: number; span?: number; spanX?: number; spanY?: number; y?: number }

/** Width of a map callout in px (kept fixed so it can be clamped inside the view before it is measured). */
const CALLOUT_W = 268;

/** Required credit for the street-level tiles. */
function TileCredit() {
  return (
    <span className={styles.tileCredit}>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
    </span>
  );
}

export function WorldMap({ quakes, center, selectedId, onSelect, projection = 'equalEarth', plates = false, pin = true, controls = true, toolsClassName = '', focus = null, focusedId = null, popup = null, safeArea, felt = [], onReset, onLocate, here = null }: {
  quakes: Quake[]; center: { lat: number; lon: number }; selectedId: string | null; onSelect: (q: Quake | null) => void;
  projection?: 'equalEarth' | 'mercator'; plates?: boolean; pin?: boolean; controls?: boolean; toolsClassName?: string;
  /** Zoom to this point (changing `key` re-applies it). */
  focus?: MapFocus | null;
  /** The event in focus (region view): drawn with a distinct, pulsing marker above the others. */
  focusedId?: string | null;
  /** A callout anchored to the marker of event `id` (e.g. a nearby event in the region view). */
  popup?: { id: string; content: ReactNode } | null;
  /** Px from the top and bottom of the map covered by overlays (chips, cards); a callout is kept clear of them. */
  safeArea?: () => { top: number; bottom: number };
  /** All felt sources merged into ~10 km cells (lib/felt-grid.ts), drawn as one style: intensity-coloured squares. */
  felt?: FeltGridCell[];
  /** Called when the reset-view button is pressed (e.g. to leave a focused region). */
  onReset?: () => void;
  /** Shows a "My location" button: resolves with the device position (or null), which the map then zooms to. */
  onLocate?: () => Promise<{ lat: number; lon: number } | null>;
  /** The device position, marked when it differs from `center` (the location chosen in Me). */
  here?: { lat: number; lon: number } | null;
}) {
  const { t, m, locale } = useT();
  const u = useDistance();
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  /** Redraws the outline canvas for a zoom transform (set below; called straight from the zoom handler). */
  const drawBaseRef = useRef<(t: { x: number; y: number; k: number }) => void>(() => {});
  const overRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tf, setTf] = useState({ x: 0, y: 0, k: 1 });
  /** The latest zoom transform, set in the zoom handler before React re-renders, so a redraw of the outline canvas
   *  in the same update (new events, cities, theme) uses the view just applied and not the one of the last render. */
  const tfRef = useRef(tf);
  const k = tf.k;
  // Extra world copies needed to fill the view while scrolling endlessly (bit 1 = left, bit 2 = right).
  const [sides, setSides] = useState(0);
  const [hover, setHover] = useState<{ q: Quake; x: number; y: number } | null>(null);
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef(false);
  const cursorRef = useRef<{ set: (c: string) => void; hover: () => void } | null>(null);
  const marksRef = useRef<{ q: Quake; x: number; y: number }[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const markerStyle = useMarkerStyle();
  const styleRef = useRef(markerStyle);
  const plateData = usePlates(plates);
  const lakes = useLakes();
  const mercator = projection === 'mercator';
  // Finer 1:50m coastlines once zoomed in far enough for the 1:110m outlines to look coarse (e.g. the region view).
  const detail = useDetailedWorld(mercator && k >= 4);
  const dark = useDark();
  const tiles = mercator && STREET_TILES;

  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { path, project, sc } = useMemo(() => {
    let p: GeoProjection, sc = 0;
    if (mercator) {
      // Design: scale (H/2)/1.9. On wide screens grow it so the map always fills the width.
      sc = Math.max((size.h / 2) / 1.9, size.w / (2 * Math.PI));
      p = geoMercator().rotate([-center.lon, 0]).scale(sc).translate([size.w / 2, size.h / 2]);
    } else {
      p = geoEqualEarth().rotate([-center.lon, 0]).fitExtent([[6, 6], [Math.max(7, size.w - 6), Math.max(7, size.h - 6)]], SPHERE);
    }
    return { path: geoPath(p), project: (lon: number, lat: number) => p([lon, lat]), sc };
  }, [size.w, size.h, center.lon, mercator]);
  const lakesD = useMemo(() => (lakes ? path(lakes) ?? '' : ''), [lakes, path]);
  const fine = detail && k >= 4 ? detail : null;
  const land = useMemo(() => path(fine ? fine.countries : COUNTRIES) ?? '', [fine, path]);
  const borders = useMemo(() => path(fine ? fine.borders : BORDERS) ?? '', [fine, path]);

  // One world-width in map units (Mercator spans 2π·scale horizontally); never narrower than the view.
  const worldW = mercator ? 2 * Math.PI * sc : 0;

  useEffect(() => {
    const svg = svgRef.current; if (!svg || !size.w || !size.h) return;
    const W = worldW, cx = size.w / 2;
    const z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, !mercator ? 12 : tiles && sc ? kForWebZoom(sc, TILE_MAX_ZOOM) : MAX_K_OUTLINES])
      .extent([[0, 0], [size.w, size.h]])
      // Mercator: free horizontally (wrapped below), clamped vertically. Equal Earth: stays inside the frame.
      .translateExtent(mercator ? [[-Infinity, 0], [Infinity, size.h]] : [[0, 0], [size.w, size.h]])
      .on('start', e => {
        dragRef.current = true;
        if ((e.sourceEvent as Event | null)?.type === 'mousedown') cursorRef.current?.set('grabbing');
      })
      .on('end', () => { dragRef.current = false; cursorRef.current?.hover(); })
      .on('zoom', e => {
        const { k: tk, y } = e.transform; let x = e.transform.x;
        if (W) {
          // d3 keeps the unbounded pan; draw it wrapped to within half a world of the centred position,
          // so the three copies always cover the screen however far the map is dragged.
          const kW = tk * W, x0 = cx * (1 - tk);
          let d = ((x - x0) % kW + kW) % kW; if (d >= kW / 2) d -= kW;
          x = x0 + d;
          const left = -x / tk < cx - W / 2 ? 1 : 0, right = (size.w - x) / tk > cx + W / 2 ? 2 : 0;
          setSides(left | right);
        }
        const t = `translate(${x},${y}) scale(${tk})`;
        tfRef.current = { x, y, k: tk };
        drawBaseRef.current({ x, y, k: tk }); overRef.current?.setAttribute('transform', t);
        setTf({ x, y, k: tk }); setHover(null);
      });
    zoomRef.current = z;
    let start = zoomIdentity;
    const fp = focus ? project(focus.lon, focus.lat) : null;
    if (focus && fp) {
      // Mercator draws `sc·π/180` map units per degree of longitude at every latitude.
      const per = (px: number, deg: number) => (px * 180) / (Math.PI * sc * deg);
      const fz = sc && (focus.spanX || focus.spanY) ? Math.min(focus.spanX ? per(size.w, focus.spanX) : Infinity, focus.spanY ? per(size.h, focus.spanY) : Infinity)
        : focus.span && sc ? per(Math.min(size.w, size.h), focus.span) : focus.zoom ?? 8;
      const fk = Math.min(mercator ? MAX_K_OUTLINES : 12, Math.max(1, fz));
      start = zoomIdentity.translate(size.w / 2 - fk * fp[0], size.h * (focus.y ?? 0.5) - fk * fp[1]).scale(fk);
    }
    // Double tap (or double click) doubles the zoom around that point; Shift + double click halves it (d3-zoom's own
    // handler, which also recognises a touch double tap and cancels the browser's double click).
    const sel = select(svg).call(z).call(z.transform, start);
    return () => { sel.on('.zoom', null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-apply only when the focus target (key) changes
  }, [size.w, size.h, mercator, sc, worldW, project, focus?.key, tiles]);

  // Smallest on top would hide big events, so draw ascending by magnitude.
  const dots = useMemo(() => quakes
    .map(q => ({ q, xy: project(q.lon, q.lat) }))
    .filter((d): d is { q: Quake; xy: [number, number] } => !!d.xy && Number.isFinite(d.xy[0]))
    .sort((a, b) => a.q.mag - b.q.mag), [quakes, project]);
  const selected = dots.find(d => d.q.id === selectedId);
  const focused = focusedId ? dots.find(d => d.q.id === focusedId) : undefined;
  // Screen position of the callout's event: the copy of the world (left, centre or right) that is on screen.
  const popDot = popup ? dots.find(d => d.q.id === popup.id) : undefined;
  const popAt = popDot && (() => {
    const offs = worldW ? [0, -worldW, worldW] : [0];
    for (const off of offs) {
      const sx = tf.x + tf.k * (popDot.xy[0] + off), sy = tf.y + tf.k * popDot.xy[1];
      if (sx >= 0 && sx <= size.w && sy >= 0 && sy <= size.h) {
        return markerStyle === 'pins' ? { x: sx, y: sy - PIN_HEAD, r: PIN_R + 2 } : { x: sx, y: sy, r: dotRadius(popDot.q.mag) + 2 };
      }
    }
    return null;
  })();
  const me = pin ? project(center.lon, center.lat) : null;
  // The device position, when it isn't the chosen location itself (more than ~100 m away).
  const away = here && Math.hypot(here.lat - center.lat, here.lon - center.lon) > 0.001 ? project(here.lon, here.lat) : null;
  // Felt cells (0.1° squares) in map units, with their centre for the minimum on-screen size.
  const feltSquares = useMemo(() => felt.flatMap(c => {
    const d = FELT_CELL_DEG / 2, a = project(c.lon - d, Math.min(89, c.lat + d)), b = project(c.lon + d, Math.max(-89, c.lat - d)), m = project(c.lon, c.lat);
    return a && b && m ? [{ key: `${c.lat},${c.lon}`, fill: feltColor(c.mmi), x: m[0], y: m[1], w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) }] : [];
  }), [felt, project]);
  // Other events are dimmed while felt cells are shown.
  const overlay = feltSquares.length > 0;
  // Event markers are drawn in screen pixels (not inside the zoomed group), so they keep the same size at every
  // zoom and stay precise and tappable at street level, where the zoom factor reaches tens of thousands.
  // Each world copy on screen (endless scrolling) gets its own marker.
  const marks = useMemo(() => {
    const offs = worldW ? [0, -worldW, worldW] : [0], out: { q: Quake; x: number; y: number; key: string }[] = [];
    for (const { q, xy } of dots) for (const off of offs) {
      const x = tf.x + tf.k * (xy[0] + off), y = tf.y + tf.k * xy[1];
      if (x > -30 && x < size.w + 30 && y > -10 && y < size.h + 40) out.push({ q, x, y, key: `${q.id}@${off}` });
    }
    return out;
  }, [dots, tf, worldW, size.w, size.h]);
  // Pins move under a still mouse when the map zooms or pans, so the cursor is re-checked whenever they move.
  useEffect(() => { marksRef.current = marks; cursorRef.current?.hover(); }, [marks]);
  const toScreen = (xy: [number, number]) => {
    for (const off of worldW ? [0, -worldW, worldW] : [0]) {
      const x = tf.x + tf.k * (xy[0] + off), y = tf.y + tf.k * xy[1];
      if (x > -30 && x < size.w + 30) return { x, y };
    }
    return null;
  };
  const selAt = selected ? toScreen(selected.xy) : null, focAt = focused ? toScreen(focused.xy) : null, meAt = me ? toScreen(me) : null;
  const hereAt = away ? toScreen(away) : null;

  // Tap or click: the nearest pin within reach of a fingertip (about 44 px across on touch) is selected; empty map
  // clears the selection.
  const nearest = (px: number, py: number, touch: boolean) => {
    let best: Quake | null = null, bestD = Infinity;
    for (const mk of marksRef.current) {
      // Distance to the pin's head (where the number is) or the circle's centre; the reach covers the whole marker.
      const { dy, reach } = markerHit(styleRef.current, mk.q.mag, touch);
      const d = Math.hypot(mk.x - px, mk.y + dy - py);
      if (d <= reach && d < bestD) { best = mk.q; bestD = d; }
    }
    return best;
  };
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const b = svgRef.current!.getBoundingClientRect();
    const best = nearest(e.clientX - b.left, e.clientY - b.top, (e.nativeEvent as PointerEvent).pointerType !== 'mouse');
    if (best) onSelect(best); else if (selectedId) onSelect(null);
  };
  // Mouse cursor (as on the Globe): an arrow over the map, a pointer within reach of a pin, a closed hand while dragging.
  const setCursor = (c: string) => { const el = svgRef.current; if (el && el.style.cursor !== c) el.style.cursor = c; };
  const hoverCursor = () => {
    const m = mouseRef.current;
    if (!dragRef.current) setCursor(m && nearest(m.x, m.y, false) ? 'pointer' : 'default');
  };
  const onMouseMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== 'mouse') return;
    const b = svgRef.current!.getBoundingClientRect();
    mouseRef.current = { x: e.clientX - b.left, y: e.clientY - b.top };
    hoverCursor();
    // Desktop tooltip for the marker under the mouse (updated only when that marker changes).
    const q = dragRef.current ? null : nearest(mouseRef.current.x, mouseRef.current.y, false);
    if ((q?.id ?? null) !== (hover?.q.id ?? null)) {
      const w = wrapRef.current!.getBoundingClientRect();
      setHover(q ? { q, x: e.clientX - w.left, y: e.clientY - w.top } : null);
    }
  };
  useEffect(() => { cursorRef.current = { set: setCursor, hover: hoverCursor }; styleRef.current = markerStyle; });

  // All event markers on one canvas, redrawn whenever they move (pan, zoom), the data, the style or the theme change.
  // Strongest last so they sit on top; faded under a felt-report or felt-map overlay, except the event in view.
  useEffect(() => {
    const cv = canvasRef.current, wrap = wrapRef.current;
    if (!cv || !wrap || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(size.w * dpr) || cv.height !== Math.round(size.h * dpr)) { cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr); }
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const cs = getComputedStyle(wrap), v = (n: string) => cs.getPropertyValue(n).trim();
    const fills = [0, 1, 2, 3, 4, 5].map(i => v(`--mag-${i}`)), inks = [0, 1, 2, 3, 4, 5].map(i => v(`--mag-ink-${i}`));
    const edge = v('--surface'), font = getComputedStyle(document.body).fontFamily, tsuInk = v('--tsu-ink');
    for (const { q, x, y } of marks) {
      if (q.id === selectedId || q.id === focusedId) continue; // drawn above, in SVG
      const i = magIndex(q.mag);
      ctx.globalAlpha = overlay ? 0.3 : 1;
      const tone = tsunamiTone(q.tsunamiAlert);
      stampSprite(ctx, markerSprite({ style: markerStyle, mag: q.mag, fill: fills[i], ink: inks[i], edge, font, badge: tone ? { fill: v(`--tsu-${tone}`), ink: tsuInk } : null }), x, y);
    }
    ctx.globalAlpha = 1;
  }, [marks, markerStyle, dark, overlay, selectedId, focusedId, size.w, size.h]);

  // Street-level tiles: fade in over the outlines between web zoom 6.5 and 7.5. Only the tiles in view at the
  // current level are requested (OSM tile policy: no prefetching); the outlines show through while they load.
  const zw = tiles && sc ? webZoom(sc, k) : 0;
  const tileAlpha = tiles ? tileOpacity(zw) : 0;
  const streetTiles = useMemo(() => (
    tileAlpha && size.w ? visibleTiles({ w: size.w, h: size.h, sc, lon0: center.lon, tf }) : []
  ), [tileAlpha, size.w, size.h, sc, center.lon, tf]);

  // When a callout opens, keep it clear of the overlays: pan its marker into the free band if needed (animated).
  const [safe, setSafe] = useState({ top: 0, bottom: 0 });
  const popKey = popup?.id ?? null;
  useEffect(() => {
    if (!popKey) return;
    const sa = safeArea?.() ?? { top: 0, bottom: 0 };
    setSafe(sa); // eslint-disable-line react-hooks/set-state-in-effect -- measured from the DOM when a callout opens
    const svg = svgRef.current, z = zoomRef.current;
    if (!svg || !z) return;
    const s = svg.getBoundingClientRect();
    // The marker exists once per drawn world copy; use the one on screen (aim at the pin head / circle centre).
    const mk = marksRef.current.find(mm => mm.q.id === popKey && mm.x >= 0 && mm.x <= s.width);
    if (!mk) return;
    const x = mk.x, y = mk.y + markerHit(styleRef.current, mk.q.mag, false).dy;
    const minY = sa.top + 120, maxY = s.height - sa.bottom - 24;
    const dy = y < minY ? minY + 20 - y : y > maxY ? maxY - 20 - y : 0;
    const dx = x < 24 ? 40 - x : x > s.width - 24 ? s.width - 40 - x : 0;
    if (!dx && !dy) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let done = 0, raf = 0; const t0 = performance.now(), D = reduce ? 1 : 260;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / D), e = 1 - (1 - p) ** 3, f = e - done; done = e;
      const zk = zoomTransform(svg).k;
      select(svg).call(z.translateBy, (dx * f) / zk, (dy * f) / zk);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per opened callout
  }, [popKey]);

  const zoomBy = (f: number) => { const z = zoomRef.current, s = svgRef.current; if (z && s) select(s).call(z.scaleBy, f); };
  const reset = () => { flight.current?.(); const z = zoomRef.current, s = svgRef.current; if (z && s) select(s).call(z.transform, zoomIdentity); onReset?.(); };

  // "My location": glide to the device position, ~LOCATE_SPAN° across the shorter side (street level begins). The centre
  // of the view moves in a straight line while the scale changes evenly; a drag, pinch or wheel stops it.
  const flight = useRef<(() => void) | null>(null);
  const [locating, setLocating] = useState(false);
  const flyTo = (lat: number, lon: number) => {
    const z = zoomRef.current, s = svgRef.current, fp = project(lon, lat);
    if (!z || !s || !fp || !size.w || !size.h) return;
    flight.current?.();
    const { w, h } = size, fz = mercator && sc ? (Math.min(w, h) * 180) / (Math.PI * sc * LOCATE_SPAN) : 8;
    const k1 = Math.min(z.scaleExtent()[1], Math.max(1, fz));
    const from = zoomTransform(s);
    let x0 = from.x;
    if (worldW) { // start from the copy of the world nearest the centred one, so the glide is never more than half a world
      const kW = from.k * worldW, base = (w / 2) * (1 - from.k);
      let d = ((x0 - base) % kW + kW) % kW; if (d >= kW / 2) d -= kW;
      x0 = base + d;
    }
    const c0 = { x: (w / 2 - x0) / from.k, y: (h / 2 - from.y) / from.k }, c1 = { x: fp[0], y: fp[1] };
    const at = (k: number, c: { x: number; y: number }) => zoomIdentity.translate(w / 2 - k * c.x, h / 2 - k * c.y).scale(k);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { select(s).call(z.transform, at(k1, c1)); return; }
    let raf = 0;
    const t0 = performance.now(), stop = () => { cancelAnimationFrame(raf); s.removeEventListener('pointerdown', stop); s.removeEventListener('wheel', stop); flight.current = null; };
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / LOCATE_MS), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      const k = from.k * (k1 / from.k) ** e;
      select(s).call(z.transform, at(k, { x: c0.x + (c1.x - c0.x) * e, y: c0.y + (c1.y - c0.y) * e }));
      if (u < 1) raf = requestAnimationFrame(step); else stop();
    };
    s.addEventListener('pointerdown', stop); s.addEventListener('wheel', stop, { passive: true });
    flight.current = stop;
    raf = requestAnimationFrame(step);
  };
  useEffect(() => () => flight.current?.(), []);
  const locate = async () => {
    if (!onLocate || locating) return;
    setLocating(true);
    const p = await onLocate();
    setLocating(false);
    if (p) flyTo(p.lat, p.lon);
  };

  // The world layer (sea, land, lakes, borders; Equal Earth adds the sphere and graticule) on a canvas: Path2D shapes
  // in map units, redrawn with the zoom transform. On the Mercator map it is repeated one world-width to the left and
  // right while scrolling. Lines keep their screen width at every zoom (as the SVG's non-scaling strokes did).
  const shapes = useMemo(() => {
    if (typeof Path2D === 'undefined') return null;
    return {
      land: new Path2D(land), borders: new Path2D(borders), lakes: lakesD ? new Path2D(lakesD) : null,
      sphere: mercator ? null : new Path2D(path(SPHERE) ?? ''), grat: mercator ? null : new Path2D(path(GRATICULE) ?? ''),
    };
  }, [land, borders, lakesD, mercator, path]);
  const hideOutlines = zw >= HIDE_OUTLINES_FROM;
  // City names once zoomed in to a region (lib/cities.ts), in map units; drawn on the base canvas under the events, at
  // a fixed screen size, fading out as the street tiles (which have their own names) fade in.
  const regionZoom = mercator && sc ? webZoom(sc, k) : 0;
  const cities = useCities(regionZoom >= CITIES_FROM - 0.5);
  const cityPts = useMemo(() => {
    if (!cities || !mercator) return null;
    const m = new Map<City, [number, number]>();
    for (const c of cities) { const p = project(c.lon, c.lat); if (p) m.set(c, p); }
    return m;
  }, [cities, mercator, project]);
  // Event positions in map units, so names keep clear of the markers.
  const quakePts = useMemo(() => (cityPts ? quakes.map(q => ({ p: project(q.lon, q.lat), r: dotRadius(q.mag) })) : []), [cityPts, quakes, project]);
  useEffect(() => {
    const cv = baseCanvasRef.current, wrap = wrapRef.current;
    if (!cv || !wrap || !size.w || !shapes) return;
    const cs = getComputedStyle(wrap), v = (n: string) => cs.getPropertyValue(n).trim();
    const col = { sea: v('--map-sea'), land: v('--map-land'), line: v('--map-line'), grat: v('--map-grat'), label: v('--map-label'), halo: v('--map-label-halo') };
    const font = `600 11px ${getComputedStyle(document.body).fontFamily}`, widths = new Map<string, number>();
    const cityList = cityPts ? [...cityPts.keys()] : [];
    const dpr = window.devicePixelRatio || 1, W = worldW, cx = size.w / 2;
    if (cv.width !== Math.round(size.w * dpr) || cv.height !== Math.round(size.h * dpr)) { cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr); }
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const draw = ({ x, y, k: tk }: { x: number; y: number; k: number }) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = col.sea; ctx.fillRect(0, 0, size.w, size.h);
      if (hideOutlines) return; // street tiles cover the map from here
      const offs = W ? [0, ...(-x / tk < cx - W / 2 ? [-W] : []), ...((size.w - x) / tk > cx + W / 2 ? [W] : [])] : [0];
      for (const off of offs) {
        ctx.setTransform(dpr * tk, 0, 0, dpr * tk, dpr * (x + tk * off), dpr * y);
        if (shapes.sphere) { ctx.fillStyle = col.sea; ctx.fill(shapes.sphere); }
        if (shapes.grat) { ctx.strokeStyle = col.grat; ctx.lineWidth = 1 / tk; ctx.stroke(shapes.grat); }
        ctx.fillStyle = col.land; ctx.fill(shapes.land);
        if (shapes.lakes) { ctx.fillStyle = col.sea; ctx.fill(shapes.lakes); ctx.strokeStyle = col.line; ctx.lineWidth = 0.5 / tk; ctx.stroke(shapes.lakes); }
        ctx.strokeStyle = col.line; ctx.lineWidth = 0.6 / tk; ctx.lineJoin = 'round'; ctx.stroke(shapes.borders);
      }
      // City names: a dot and the name beside it, with a halo so they read over land, sea and borders.
      const zNow = cityPts && sc ? webZoom(sc, tk) : 0;
      const alpha = tiles ? 1 - tileOpacity(zNow) : 1;
      if (!cityPts || zNow < CITIES_FROM || alpha <= 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = font; ctx.textBaseline = 'middle';
      const measure = (s: string) => { let w = widths.get(s); if (w == null) { w = ctx.measureText(s).width; widths.set(s, w); } return w; };
      const at = (c: City) => {
        const p = cityPts.get(c); if (!p) return null;
        for (const off of W ? [0, -W, W] : [0]) {
          const sx = x + tk * (p[0] + off);
          if (sx >= 0 && sx <= size.w) return { x: sx, y: y + tk * p[1] };
        }
        return null;
      };
      const blocked: Box[] = overlayBoxes(wrap.parentElement, cv); // zoom buttons and the page's cards over the map
      for (const { p, r } of quakePts) {
        if (!p) continue;
        for (const off of W ? [0, -W, W] : [0]) {
          const sx = x + tk * (p[0] + off), sy = y + tk * p[1];
          if (sx < -20 || sx > size.w + 20 || sy < -40 || sy > size.h + 20) continue;
          // Pins (the focused one drawn 1.3× with its pulse) or circles, with a little room.
          blocked.push(styleRef.current === 'pins' ? [sx - 16, sy - 40, sx + 16, sy + 8] : [sx - r - 4, sy - r - 4, sx + r + 4, sy + r + 4]);
        }
      }
      ctx.globalAlpha = alpha; ctx.lineJoin = 'round';
      for (const l of placeLabels(cityList, zNow, locale, at, measure, size, undefined, blocked)) {
        ctx.beginPath(); ctx.arc(l.x, l.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = col.label; ctx.strokeStyle = col.halo; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke();
        ctx.textAlign = l.w >= 0 ? 'left' : 'right';
        const tx = l.w >= 0 ? l.x + 6 : l.x - 6;
        ctx.lineWidth = 3; ctx.strokeText(l.text, tx, l.y); ctx.fillText(l.text, tx, l.y);
      }
      ctx.globalAlpha = 1;
    };
    drawBaseRef.current = draw;
    draw(tfRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- size.w / size.h are listed; the view comes from tfRef
  }, [shapes, size.w, size.h, worldW, dark, hideOutlines, cityPts, quakePts, locale, sc, tiles]);

  // Everything drawn over the map (and over the street tiles): plates, felt layers, events, markers.
  const over = (
    <>
      {plates && plateData && (
        <path d={path(plateData) ?? ''} fill="none" stroke="var(--map-plate)" strokeWidth={1.4} strokeOpacity={0.6} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      )}
      {feltSquares.length > 0 && (
        <g aria-hidden="true" pointerEvents="none" opacity={0.72}>
          {feltSquares.map(c => {
            // At least ~10 screen px across, so single cells stay visible in the region view.
            const w = Math.max(c.w, 10 / k), h = Math.max(c.h, 10 / k);
            return <rect key={c.key} x={c.x - w / 2} y={c.y - h / 2} width={w} height={h} rx={Math.min(w, h) * 0.2} fill={c.fill} />;
          })}
        </g>
      )}
    </>
  );
  const offsets = worldW ? [0, ...(sides & 1 ? [-worldW] : []), ...(sides & 2 ? [worldW] : [])] : [0];

  return (
    <div ref={wrapRef} className={styles.mapWrap} onMouseLeave={() => setHover(null)}>
      {/* The app's outlines (sea, land, lakes, borders) on a canvas under everything else. */}
      {size.w > 0 && <canvas ref={baseCanvasRef} className={styles.baseCanvas} style={{ width: size.w, height: size.h }} aria-hidden="true" />}
      {size.w > 0 && (
        <svg ref={svgRef} width={size.w} height={size.h} role="img" aria-label={t('count', { n: quakes.length })} className={styles.mapSvg}
          onClick={pick} onPointerMove={onMouseMove} onPointerLeave={() => { mouseRef.current = null; }}>
          {streetTiles.length > 0 && (
            <g aria-hidden="true" pointerEvents="none" opacity={tileAlpha} className={dark ? styles.tilesDark : undefined}>
              {streetTiles.map(tl => (
                <image key={tl.key} href={osmTileUrl(tl)} x={tl.left} y={tl.top}
                  width={tl.size + 0.5} height={tl.size + 0.5} preserveAspectRatio="none" />
              ))}
            </g>
          )}
          <g ref={overRef}>
            {offsets.map(off => (
              <g key={off} transform={off ? `translate(${off},0)` : undefined}>{over}</g>
            ))}
          </g>
        </svg>
      )}
      {size.w > 0 && (
        <>
          {/* Event markers in screen pixels (same size at every zoom); colours follow light/dark mode (--mag-N). */}
          <canvas ref={canvasRef} className={styles.markCanvas} style={{ width: size.w, height: size.h }} aria-hidden="true" />
          <svg width={size.w} height={size.h} className={styles.markOverlay} aria-hidden="true">
            {selected && selAt && selected !== focused && <Marker q={selected.q} x={selAt.x} y={selAt.y} style={markerStyle} scale={1.15} />}
            {/* The event in focus: larger, with an ink outline and a pulse spreading from it. */}
            {focused && focAt && <g data-focus-marker=""><Marker q={focused.q} x={focAt.x} y={focAt.y} style={markerStyle} scale={1.3} focus /></g>}
            {meAt && (
              <g transform={`translate(${meAt.x},${meAt.y})`}>
                <circle r={14} fill="var(--violet)" fillOpacity={0.2} />
                <circle r={5.5} fill="var(--violet)" stroke="#fff" strokeWidth={2} />
              </g>
            )}
            {/* The device position (another location is chosen in Me): a ring round the dot tells it apart. */}
            {hereAt && (
              <g transform={`translate(${hereAt.x},${hereAt.y})`} data-here="">
                <circle r={14} fill="var(--violet)" fillOpacity={0.2} />
                <circle r={9} fill="none" stroke="var(--violet)" strokeWidth={2} />
                <circle r={4.5} fill="var(--violet)" stroke="#fff" strokeWidth={1.5} />
              </g>
            )}
          </svg>
        </>
      )}
      {controls && (
        <div className={`${styles.mapTools} ${toolsClassName}`} data-map-overlay="">
          <button type="button" onClick={() => zoomBy(1.6)} aria-label={m.dash.zoom_in} title={m.dash.zoom_in}><span className="ms">add</span></button>
          <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label={m.dash.zoom_out} title={m.dash.zoom_out}><span className="ms">remove</span></button>
          <button type="button" onClick={reset} aria-label={m.dash.reset_view} title={m.dash.reset_view}><span className="ms">fit_screen</span></button>
          {onLocate && (
            <button type="button" onClick={() => void locate()} aria-label={m.acct.my_location} title={m.acct.my_location} aria-busy={locating}>
              <span className="ms">my_location</span>
            </button>
          )}
        </div>
      )}
      {/* Bottom right, kept above whatever covers the bottom of the map (the page sets --map-bottom-inset). */}
      {tileAlpha > 0 && <div className={styles.tileCreditBottom}><TileCredit /></div>}
      {popup && popAt && (() => {
        const left = Math.min(Math.max(popAt.x - CALLOUT_W / 2, 8), Math.max(8, size.w - CALLOUT_W - 8));
        const below = popAt.y - popAt.r - 100 < safe.top;
        return (
          <div className={`${styles.callout} ${below ? styles.calloutBelow : ''}`} data-callout=""
            style={{ left, width: Math.min(CALLOUT_W, size.w - 16), top: below ? popAt.y + popAt.r + 12 : popAt.y - popAt.r - 12, '--arrow': `${popAt.x - left}px` } as React.CSSProperties}>
            {popup.content}
          </div>
        );
      })()}
      {hover && hover.q.id !== popup?.id && (
        <div className={styles.tooltip} style={{ left: Math.min(hover.x + 14, size.w - 230), top: Math.max(hover.y - 12, 8) }}>
          <strong>M{hover.q.mag.toFixed(1)} · {hover.q.region}</strong>
          <span>{u.text(hover.q.title)}</span>
          <span>{timeAgo(t as never, hover.q.time)} · ↓ {u.depth(hover.q.depthKm)}</span>
        </div>
      )}
    </div>
  );
}
