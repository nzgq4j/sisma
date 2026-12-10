import { describe, expect, it } from 'vitest';
import { frameBox } from './frame';
import { sceneZ } from './shared';

const q = (x: number, y: number, depth: number) => ({ x, y, depth });

describe('frameBox', () => {
  it('needs at least 3 earthquakes in the window', () => {
    expect(frameBox([q(100, 0, 10), q(200, 0, 20)], 0, 1600, 50)).toBeNull();
    expect(frameBox([q(100, 0, 10), q(200, 0, 20), q(5000, 0, 30)], 0, 1600, 50)).toBeNull();
  });

  it('frames the earthquakes, not the whole 700 km block', () => {
    const qs = Array.from({ length: 50 }, (_, i) => q(i * 32, (i % 5) * 20, 10 + (i % 10) * 15));
    const b = frameBox(qs, 0, 1600, 50)!;
    expect(b.y1).toBe(50);
    expect(b.y0).toBeGreaterThan(-200); // deepest 145 km + room, far above −700
    expect(b.y0).toBeLessThanOrEqual(-145);
    expect(b.x0).toBeGreaterThanOrEqual(-800);
    expect(b.x1).toBeLessThanOrEqual(800);
  });

  it('keeps minimum sizes and stays inside the window', () => {
    const b = frameBox([q(10, 0, 5), q(12, 0, 6), q(14, 0, 7)], 0, 1600, 40)!;
    expect(b.x1 - b.x0).toBeCloseTo(1600 * 0.35, 5);
    expect(b.x0).toBe(-800); // pushed in from the window's start
    expect(b.y0).toBe(-75); // at least 60 km down, plus room
    expect(b.z1 - b.z0).toBeGreaterThanOrEqual(300);
  });

  it('keeps the route (z = 0) in view across', () => {
    const qs = Array.from({ length: 10 }, (_, i) => q(i * 100, 300 + i, 20));
    const b = frameBox(qs, 0, 1600, 40)!;
    expect(b.z0).toBeLessThanOrEqual(Math.min(0, sceneZ(300)));
    expect(b.z1).toBeGreaterThanOrEqual(Math.max(0, sceneZ(300)));
  });

  it('ignores a single stray deep event', () => {
    const qs = Array.from({ length: 100 }, (_, i) => q(i * 16, 0, 20));
    qs.push(q(800, 0, 650));
    const b = frameBox(qs, 0, 1600, 40)!;
    expect(b.y0).toBeGreaterThan(-100);
  });
});
