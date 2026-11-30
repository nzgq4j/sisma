// The app store the native app sells sisma+ through: Google Play in the Android app (lib/play-client.ts), the App
// Store in the iOS app (lib/app-store-client.ts); null on the website (Stripe). The paywall uses these.
import type { Billing } from './entitlements';
import { appStorePrices, appStoreReady, buyWithAppStore, restoreAppStore } from './app-store-client';
import { isIosApp } from './native';
import { buyWithPlay, inApp, playBillingReady, playPrices, restorePlay } from './play-client';

export type Store = 'play' | 'app_store';
export type StoreResult = 'ok' | 'cancelled' | 'none' | 'error' | 'mismatch' | 'unavailable';

export const appStore = (): Store | null => (inApp() ? 'play' : isIosApp() ? 'app_store' : null);
export const storeReady = (s: Store) => (s === 'app_store' ? appStoreReady() : playBillingReady());
export const storePrices = (s: Store): Promise<Partial<Record<Billing, string>>> => (s === 'app_store' ? appStorePrices() : playPrices());
export const buyInStore = (s: Store, b: Billing, userId: string, token: string): Promise<StoreResult> =>
  s === 'app_store' ? buyWithAppStore(b, userId, token) : buyWithPlay(b, userId, token);
export const restoreStore = (s: Store, userId: string, token: string): Promise<StoreResult> =>
  s === 'app_store' ? restoreAppStore(userId, token) : restorePlay(userId, token);
