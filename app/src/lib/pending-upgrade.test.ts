import { beforeEach, describe, expect, it } from 'vitest';
import { autoCheckoutUsed, clearPendingUpgrade, markAutoCheckout, setPendingRange, setPendingUpgrade, takePendingRange, takePendingUpgrade } from './pending-upgrade';
import { limits } from './entitlements';
import { RANGE_DAYS } from './quakes/types';

// Minimal localStorage for the node test environment.
const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: k => void store.delete(k),
  clear: () => store.clear(), key: i => [...store.keys()][i] ?? null, get length() { return store.size; },
} as Storage;

describe('pending upgrade', () => {
  beforeEach(() => localStorage.clear());
  it('returns the saved plan once', () => {
    setPendingUpgrade('yearly');
    expect(takePendingUpgrade()).toBe('yearly');
    expect(takePendingUpgrade()).toBeNull();
  });
  it('expires after an hour', () => {
    setPendingUpgrade('yearly');
    expect(takePendingUpgrade(Date.now() + 61 * 60 * 1000)).toBeNull();
  });
  it('can be cleared', () => {
    setPendingUpgrade('yearly');
    clearPendingUpgrade();
    expect(takePendingUpgrade()).toBeNull();
  });
  it('continues a monthly choice saved before sisma+ became yearly only as yearly', () => {
    localStorage.setItem('sisma.pendingUpgrade', JSON.stringify({ billing: 'monthly', at: Date.now() }));
    expect(takePendingUpgrade()).toBe('yearly');
  });
  it('ignores bad data', () => {
    localStorage.setItem('sisma.pendingUpgrade', '{"billing":"weekly","at":1}');
    expect(takePendingUpgrade()).toBeNull();
  });
});

describe('automatic checkout after sign-up', () => {
  beforeEach(() => localStorage.clear());
  it('runs once per account on this device', () => {
    expect(autoCheckoutUsed('u1')).toBe(false);
    markAutoCheckout('u1');
    expect(autoCheckoutUsed('u1')).toBe(true);
    expect(autoCheckoutUsed('u2')).toBe(false);
  });
  it('keeps the last 10 accounts', () => {
    for (let i = 0; i < 12; i++) markAutoCheckout(`u${i}`);
    expect(autoCheckoutUsed('u11')).toBe(true);
    expect(autoCheckoutUsed('u0')).toBe(false);
  });
});

describe('pending range', () => {
  beforeEach(() => localStorage.clear());
  it('returns the chosen sisma+ range once', () => {
    setPendingRange('30d');
    expect(takePendingRange()).toBe('30d');
    expect(takePendingRange()).toBeNull();
    setPendingRange('1y');
    expect(takePendingRange()).toBe('1y');
  });
  it('reads an entry saved before 30 days needed sisma+ as the year', () => {
    localStorage.setItem('sisma.pendingRange', JSON.stringify({ at: Date.now() }));
    expect(takePendingRange()).toBe('1y');
  });
  it('expires after an hour', () => {
    setPendingRange('30d');
    expect(takePendingRange(Date.now() + 61 * 60 * 1000)).toBeNull();
  });
});

describe('history by plan', () => {
  it('Free covers 24 hours and 7 days; sisma+ everything', () => {
    const covered = (plan: 'free' | 'plus') => (Object.keys(RANGE_DAYS) as (keyof typeof RANGE_DAYS)[]).filter(r => RANGE_DAYS[r] <= limits(plan).historyDays);
    expect(covered('free')).toEqual(['24h', '7d']);
    expect(covered('plus')).toEqual(['24h', '7d', '30d', '1y', 'all']);
  });
});
