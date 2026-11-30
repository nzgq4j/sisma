// Which native app the page is running in: the Capacitor shell for Android (mobile/android) or iOS (mobile/ios), or
// neither (a browser). Features tied to one store or platform check this: Google Play billing and Google's account
// picker are Android only; the iOS app gets its own sign-in, purchases and push in later steps (docs/ios-setup.md).
export type NativePlatform = 'android' | 'ios';

interface Cap { isNativePlatform?: () => boolean; getPlatform?: () => string }

export function nativePlatform(): NativePlatform | null {
  if (typeof window === 'undefined') return null;
  const c = (window as { Capacitor?: Cap }).Capacitor;
  if (!c?.isNativePlatform?.()) return null;
  const p = c.getPlatform?.();
  return p === 'ios' ? 'ios' : p === 'android' ? 'android' : null;
}
export const isAndroidApp = () => nativePlatform() === 'android';
export const isIosApp = () => nativePlatform() === 'ios';
