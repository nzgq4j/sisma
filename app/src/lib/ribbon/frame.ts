// Science → Pacific Fire Ribbon, 3D view: the box the camera frames when a view starts or is reset, fitted to the
// window's earthquakes instead of the whole 700 km block (most earthquakes are in the top 200 km). Scene units are km:
// x along the route relative to the window's centre, y up (depth is negative), z across (sceneZ).
import { sceneZ } from './shared';

export interface FrameBox { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

/** The value at a share (0–1) of a sorted list. */
function at(sorted: number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(share * (sorted.length - 1))))];
}

/**
 * The box around the earthquakes in the window [x0, x1] (km along the route), ignoring the outer 2 % on each axis so one
 * stray event doesn't decide the framing, with a little room around it and minimum sizes so a few events don't zoom in
 * too far. `top` is the highest point to keep in view (km above sea level: exaggerated land, volcanoes, labels).
 * Null with fewer than 3 earthquakes in the window: the camera then shows the whole block.
 */
export function frameBox(quakes: { x: number; y: number; depth: number }[], x0: number, x1: number, top: number): FrameBox | null {
  const inside = quakes.filter(q => q.x >= x0 && q.x <= x1);
  if (inside.length < 3) return null;
  const W = x1 - x0, centre = (x0 + x1) / 2;
  const xs = inside.map(q => q.x).sort((a, b) => a - b);
  const ds = inside.map(q => q.depth).sort((a, b) => a - b);
  const zs = inside.map(q => sceneZ(q.y)).concat(0).sort((a, b) => a - b); // keep the route (z = 0) in view

  // Along the route: at least 35 % of the window, inside it.
  let a = at(xs, 0.02) - W * 0.04, b = at(xs, 0.98) + W * 0.04;
  const minX = W * 0.35;
  if (b - a < minX) { const m = (a + b) / 2; a = m - minX / 2; b = m + minX / 2; }
  if (a < x0) { b += x0 - a; a = x0; }
  if (b > x1) { a -= b - x1; b = x1; }
  a = Math.max(x0, a);

  // Depth: from the top to just below the deepest (98th percentile) earthquake, at least 60 km down.
  const deep = Math.max(60, at(ds, 0.98)) + 15;

  // Across: the earthquakes and the route, at least 300 km.
  let za = at(zs, 0.02) - 30, zb = at(zs, 0.98) + 30;
  if (zb - za < 300) { const m = (za + zb) / 2; za = m - 150; zb = m + 150; }

  return { x0: a - centre, x1: b - centre, y0: -deep, y1: top, z0: za, z1: zb };
}
