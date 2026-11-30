import { afterEach, describe, expect, it } from 'vitest';
import { isAndroidApp, isIosApp, nativePlatform } from './native';

const g = globalThis as Record<string, unknown>;
const setCap = (cap: unknown) => { g.window = g; g.Capacitor = cap; };
afterEach(() => { delete g.Capacitor; });

describe('nativePlatform', () => {
  it('tells the Android app, the iOS app and a browser apart', () => {
    setCap({ isNativePlatform: () => true, getPlatform: () => 'android' });
    expect(nativePlatform()).toBe('android'); expect(isAndroidApp()).toBe(true); expect(isIosApp()).toBe(false);
    setCap({ isNativePlatform: () => true, getPlatform: () => 'ios' });
    expect(nativePlatform()).toBe('ios'); expect(isIosApp()).toBe(true); expect(isAndroidApp()).toBe(false);
    setCap({ isNativePlatform: () => false, getPlatform: () => 'web' });
    expect(nativePlatform()).toBeNull();
    setCap(undefined);
    expect(nativePlatform()).toBeNull();
  });
});
