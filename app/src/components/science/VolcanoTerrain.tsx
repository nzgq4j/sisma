'use client';
// Science → Pacific Fire Ribbon → a volcano's details → Terrain in 3D: the Copernicus DEM around the volcano
// (GET /api/science/ribbon/volcano-terrain, sisma+), 36 km square at 100 m, drawn in Three.js with north at the back.
// Shading comes from the surface normals under a light from the north-west (as on a hillshade); colours from height and
// slope: muted green low down, brown and ochre higher, mineral grey above about 2,000 m and dark volcanic rock on steep
// slopes, deep blue where the model is at sea level. No snow is drawn: the data has no snow or ice layer. Heights are at
// true scale or doubled; the active factor is always shown. Full screen; Escape or the close button returns.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useT } from '@/i18n/I18nProvider';
import { useAccount } from '@/components/Account';
import type { VolcanoTerrainResponse } from '@/app/api/science/ribbon/volcano-terrain/route';
import styles from './ribbon.module.css';

const BG = 0x0b1220;
type C3 = [number, number, number];
const WATER: C3 = [0.11, 0.2, 0.36], GREEN: C3 = [0.33, 0.41, 0.27], OCHRE: C3 = [0.55, 0.45, 0.31], GREY: C3 = [0.56, 0.54, 0.51], PALE: C3 = [0.66, 0.64, 0.61], ROCK: C3 = [0.22, 0.2, 0.19];
const mix = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Colour for a height (m) and slope (degrees). Exported for tests. */
export function surfaceColour(h: number, slopeDeg: number): C3 {
  if (h <= 0) return WATER;
  const base = h < 600 ? mix(GREEN, OCHRE, clamp01((h - 200) / 400))
    : h < 2000 ? mix(OCHRE, GREY, clamp01((h - 1400) / 600))
    : mix(GREY, PALE, clamp01((h - 3000) / 1500));
  return mix(base, ROCK, clamp01((slopeDeg - 22) / 18));
}

/** Decodes the base64 little-endian Int16 heights. */
export function decodeHeights(b64: string): Int16Array {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

export default function VolcanoTerrain({ n, name, onClose }: { n: number; name: string; onClose: () => void }) {
  const { m, nf } = useT();
  const k = m.ribbon;
  const { accessToken } = useAccount();
  const host = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<VolcanoTerrainResponse | null | 'error'>(null);
  const [relief, setRelief] = useState(1);
  const [webgl, setWebgl] = useState(true);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const token = await accessToken().catch(() => null);
      const r = await fetch(`/api/science/ribbon/volcano-terrain?n=${n}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }).catch(() => null);
      const d = r?.ok ? ((await r.json()) as VolcanoTerrainResponse) : null;
      if (alive) setData(d ?? 'error');
    })();
    return () => { alive = false; };
  }, [n, accessToken]);

  // Escape closes; focus starts on the close button.
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const el = host.current;
    if (!el || !data || data === 'error') return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { queueMicrotask(() => setWebgl(false)); return; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor(BG);
    el.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';

    const N = data.cells, size = data.sizeKm, cellM = data.cellM, h = decodeHeights(data.heights);
    const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const i = r * N + c, hm = h[i];
        // Slope from the neighbouring cells (central differences; one-sided at the edges).
        const dx = (h[r * N + Math.min(N - 1, c + 1)] - h[r * N + Math.max(0, c - 1)]) / (cellM * (c > 0 && c < N - 1 ? 2 : 1));
        const dz = (h[Math.min(N - 1, r + 1) * N + c] - h[Math.max(0, r - 1) * N + c]) / (cellM * (r > 0 && r < N - 1 ? 2 : 1));
        const slope = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
        pos[i * 3] = (c / (N - 1) - 0.5) * size; // east → +x
        pos[i * 3 + 1] = (hm / 1000) * relief; // km, × relief
        pos[i * 3 + 2] = (r / (N - 1) - 0.5) * size; // row 0 is north → −z (the back of the scene)
        const [cr, cg, cb] = surfaceColour(hm, slope);
        col[i * 3] = cr; col[i * 3 + 1] = cg; col[i * 3 + 2] = cb;
      }
    }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    let j = 0;
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
      const a = r * N + c, b = a + 1, d = a + N, e = d + 1;
      idx[j++] = a; idx[j++] = d; idx[j++] = b; idx[j++] = b; idx[j++] = d; idx[j++] = e;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));

    const scene = new THREE.Scene();
    scene.add(mesh);
    scene.add(new THREE.HemisphereLight(0xdde6f5, 0x2a2520, 0.75));
    const sun = new THREE.DirectionalLight(0xfff4e6, 2.2);
    sun.position.set(-30, 35, -30); // from the north-west, 45° up: the usual hillshade light
    scene.add(sun);
    // A north arrow at the back edge.
    const nLabel = (() => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64;
      const g = c.getContext('2d')!; g.fillStyle = 'rgba(214,224,240,0.95)'; g.font = '700 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', 32, 34);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
      s.scale.set(2.2, 2.2, 1); s.position.set(0, (data.max / 1000) * relief * 0.3 + 1, -size / 2 - 2.5);
      return s;
    })();
    scene.add(nLabel);

    const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
    const top = (data.max / 1000) * relief;
    /** Starting view from the south, 35° above the horizon, far enough back for the whole patch to fit the width. */
    const frame = (aspect: number) => {
      const hfov = 2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * aspect);
      const d = Math.max(size * 1.05, (size * 0.62) / Math.tan(hfov / 2)), a = (35 * Math.PI) / 180;
      cam.position.set(0, top * 0.35 + d * Math.sin(a), d * Math.cos(a));
    };
    let framed = false;
    const controls = new OrbitControls(cam, renderer.domElement);
    controls.target.set(0, top * 0.35, 0);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 4; controls.maxDistance = size * 4;
    let raf = 0;
    const render = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (controls.update()) render(); renderer.render(scene, cam); }); };
    controls.addEventListener('change', render);
    const resize = () => {
      const w = el.clientWidth, hh = el.clientHeight;
      renderer.setSize(w, hh, false);
      renderer.domElement.style.width = `${w}px`; renderer.domElement.style.height = `${hh}px`;
      cam.aspect = w / Math.max(1, hh); cam.updateProjectionMatrix();
      if (!framed && w > 0 && hh > 0) { framed = true; frame(cam.aspect); controls.update(); }
      render();
    };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    return () => {
      ro.disconnect(); cancelAnimationFrame(raf); controls.dispose();
      geo.dispose(); (mesh.material as THREE.Material).dispose();
      (nLabel.material as THREE.SpriteMaterial).map?.dispose(); nLabel.material.dispose();
      renderer.dispose(); renderer.domElement.remove();
    };
  }, [data, relief]);

  const d = data && data !== 'error' ? data : null;
  return (
    <div className={styles.vt} role="dialog" aria-modal="true" aria-label={k.vt_title.replace('{name}', name)}>
      <div className={styles.vtHead}>
        <h2><span lang="en">{name}</span><span className={styles.vtSub}>{k.vt_sub}</span></h2>
        <button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label={k.d_close}><span className="ms" aria-hidden="true">close</span></button>
      </div>
      <div className={styles.vtView}>
        <div ref={host} className={styles.vtCanvas} role="img" aria-label={k.vt_alt.replace('{name}', name)} />
        {!data && <p className={styles.vtMsg}>{k.vt_loading}</p>}
        {data === 'error' && <p className={styles.vtMsg} role="alert">{k.vt_failed}</p>}
        {!webgl && <p className={styles.vtMsg} role="alert">{k.vt_no_webgl}</p>}
        {d && <span className={styles.vtFactor}>{relief === 1 ? k.vt_true_label : k.vt_factor.replace('{n}', String(relief))}</span>}
      </div>
      <div className={styles.vtFoot}>
        <button type="button" role="switch" aria-checked={relief === 2} className={`${styles.modeSwitch} ${styles.optSwitch}`}
          aria-label={k.vt_relief} onClick={() => setRelief(relief === 2 ? 1 : 2)}>
          <span>{k.vt_relief}</span><span className={styles.switch} aria-hidden="true"><i /></span>
        </button>
        {d && <p className={styles.vtInfo}>{k.vt_scale.replace(/\{km\}/g, nf.format(d.sizeKm)).replace('{m}', nf.format(Math.round(d.cellM)))} · {k.vt_hint}</p>}
        <p className={styles.vtInfo}>{k.vt_note}</p>
        {d && d.notices.map(t => <p key={t} className={styles.vtNotice} lang="en">{t}</p>)}
      </div>
    </div>
  );
}
