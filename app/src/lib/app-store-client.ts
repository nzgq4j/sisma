// App Store in-app purchase in the iOS app (Capacitor plugin @capgo/native-purchases, StoreKit 2). The web build never
// loads the plugin: it is reached through window.Capacitor.Plugins, which only exists in the app. Purchases carry the
// account id as StoreKit's appAccountToken (the Supabase user id is a UUID, which StoreKit requires) and the signed
// transaction goes to POST /api/app-store/verify, which checks Apple's signature and records the plan.
import type { Billing } from './entitlements';
import { APP_STORE_PRODUCTS, appStoreProduct } from './app-store-config';
import { isIosApp } from './native';

interface AppleTransaction { transactionId?: string; productIdentifier?: string; jwsRepresentation?: string }
interface AppleProduct { identifier: string; priceString: string }
interface NativePurchases {
  isBillingSupported(): Promise<{ isBillingSupported: boolean }>;
  getProducts(o: { productIdentifiers: string[]; productType: 'subs' }): Promise<{ products: AppleProduct[] }>;
  purchaseProduct(o: { productIdentifier: string; productType: 'subs'; appAccountToken: string }): Promise<AppleTransaction>;
  getPurchases(o: { productType: 'subs'; appAccountToken?: string }): Promise<{ purchases: AppleTransaction[] }>;
  restorePurchases(): Promise<void>;
  manageSubscriptions(): Promise<void>;
}
const plugin = (): NativePurchases | null => {
  if (typeof window === 'undefined' || !isIosApp()) return null;
  return (window as { Capacitor?: { Plugins?: { NativePurchases?: NativePurchases } } }).Capacitor?.Plugins?.NativePurchases ?? null;
};

export type AppStoreResult = 'ok' | 'cancelled' | 'none' | 'error' | 'mismatch' | 'unavailable';

/** In-app purchase works here (the iOS app, and not turned off in Screen Time). */
export async function appStoreReady(): Promise<boolean> {
  const p = plugin();
  if (!p) return false;
  try { return (await p.isBillingSupported()).isBillingSupported; } catch { return false; }
}

/** Local prices, as the App Store shows them, when available. */
export async function appStorePrices(): Promise<Partial<Record<Billing, string>>> {
  const p = plugin();
  if (!p) return {};
  try {
    const { products } = await p.getProducts({ productIdentifiers: Object.values(APP_STORE_PRODUCTS), productType: 'subs' });
    const out: Partial<Record<Billing, string>> = {};
    for (const x of products) { const b = appStoreProduct(x.identifier); if (b && x.priceString) out[b] = x.priceString; }
    return out;
  } catch { return {}; }
}

/** Sends a plugin error (message only) to the server log, so failures in the app can be diagnosed. */
function reportError(stage: 'purchase' | 'restore', e: unknown, accessToken: string) {
  const body = JSON.stringify({ stage, store: 'app_store', code: String((e as { code?: unknown })?.code ?? ''), message: String((e as { message?: unknown })?.message ?? e ?? '') });
  void fetch('/api/play/client-error', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` }, body }).catch(() => {});
}

async function report(jws: string, accessToken: string): Promise<AppStoreResult> {
  const r = await fetch('/api/app-store/verify', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ jws }) }).catch(() => null);
  if (!r) return 'error';
  if (r.ok) return 'ok';
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  return j.error === 'account_mismatch' || j.error === 'in_use' ? 'mismatch' : 'error';
}

/** Buys the plan through the App Store and reports it. */
export async function buyWithAppStore(billing: Billing, userId: string, accessToken: string): Promise<AppStoreResult> {
  const p = plugin();
  if (!p) return 'error';
  let t: AppleTransaction;
  try {
    t = await p.purchaseProduct({ productIdentifier: APP_STORE_PRODUCTS[billing], productType: 'subs', appAccountToken: userId });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/cancel/i.test(msg)) return 'cancelled'; // StoreKit .userCancelled ("User cancelled")
    reportError('purchase', e, accessToken);
    if (/pending/i.test(msg)) return 'error'; // Ask to Buy: Apple's notification records it once approved
    if (/not found|invalid product/i.test(msg)) return 'unavailable';
    return 'error';
  }
  return t.jwsRepresentation ? report(t.jwsRepresentation, accessToken) : 'error';
}

/** Restore: syncs with the App Store (may ask for the Apple Account password) and reports this account's subscriptions. */
export async function restoreAppStore(userId: string, accessToken: string): Promise<AppStoreResult> {
  const p = plugin();
  if (!p) return 'error';
  let purchases: AppleTransaction[];
  try {
    await p.restorePurchases().catch(() => {}); // AppStore.sync(); getPurchases still reads what is on the device
    purchases = (await p.getPurchases({ productType: 'subs' })).purchases;
  } catch (e) { reportError('restore', e, accessToken); return 'error'; }
  const ours = purchases.filter(x => x.jwsRepresentation && (!x.productIdentifier || appStoreProduct(x.productIdentifier)));
  if (!ours.length) return 'none';
  let result: AppStoreResult = 'error';
  for (const x of ours.reverse()) { result = await report(x.jwsRepresentation!, accessToken); if (result === 'ok') break; }
  return result;
}

/** Apple's subscription management sheet (in the app), or false when it can't be shown here. */
export async function manageAppStore(): Promise<boolean> {
  const p = plugin();
  if (!p) return false;
  try { await p.manageSubscriptions(); return true; } catch { return false; }
}
