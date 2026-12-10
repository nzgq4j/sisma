import { describe, expect, it } from 'vitest';
import { RELIEF, reliefHeight } from './shared';

describe('reliefHeight', () => {
  it('stretches land only: the sea floor and sea level stay at true scale', () => {
    expect(reliefHeight(3776, RELIEF.enhanced)).toBe(37760);
    expect(reliefHeight(0, RELIEF.enhanced)).toBe(0);
    expect(reliefHeight(-7000, RELIEF.enhanced)).toBe(-7000);
    expect(reliefHeight(-7000, 20)).toBe(-7000);
  });
  it('keeps a shallow earthquake below a deep sea floor whatever the relief', () => {
    // An earthquake 10 km down (−10,000 m) under 7 km of water stays below the floor drawn at ×10.
    expect(reliefHeight(-7000, RELIEF.enhanced)).toBeGreaterThan(-10000);
  });
});
