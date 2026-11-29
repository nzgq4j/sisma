import { describe, expect, it } from 'vitest';
import { isNewRelease, quietMoment } from './update-check';

describe('isNewRelease', () => {
  it('is true only for a different, known deployment not already reloaded for', () => {
    expect(isNewRelease('dpl_a', 'dpl_b', null)).toBe(true);
    expect(isNewRelease('dpl_a', 'dpl_a', null)).toBe(false);
    expect(isNewRelease('dpl_a', null, null)).toBe(false);
    expect(isNewRelease(null, 'dpl_b', null)).toBe(false);
    expect(isNewRelease('dpl_a', 'dpl_b', 'dpl_b')).toBe(false); // already reloaded for it: no loop
  });
});

describe('quietMoment', () => {
  /** A stand-in document: media elements with their paused state, and the focused element. */
  const doc = (media: { paused: boolean }[], active: Partial<HTMLElement> | null) =>
    ({ querySelectorAll: () => media, activeElement: active } as unknown as Document);

  it('waits while sound is playing or a field is being edited', () => {
    expect(quietMoment(doc([], { tagName: 'BUTTON' }))).toBe(true);
    expect(quietMoment(doc([{ paused: true }], null))).toBe(true);
    expect(quietMoment(doc([{ paused: false }], null))).toBe(false);
    expect(quietMoment(doc([], { tagName: 'INPUT' }))).toBe(false);
    expect(quietMoment(doc([], { tagName: 'TEXTAREA' }))).toBe(false);
    expect(quietMoment(doc([], { tagName: 'DIV', isContentEditable: true }))).toBe(false);
  });
});
