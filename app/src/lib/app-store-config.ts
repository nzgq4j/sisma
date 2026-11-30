// App Store ids shared by the iOS app and the server (App Store Connect: one auto-renewable subscription, sisma+
// yearly, in a subscription group; the free trial is its introductory offer for new subscribers). docs/ios-setup.md
import { PRICES, type Billing } from './entitlements';

export const APP_STORE_BUNDLE_ID = 'io.sisma.app';
/** Auto-renewable subscription product ids, as in PRICES. */
export const APP_STORE_PRODUCTS = { yearly: PRICES.yearly.appStoreProductId } as Record<Billing, string>;
/** The billing interval of an App Store product id, or null if it is not one of ours. */
export const appStoreProduct = (productId: string | undefined): Billing | null =>
  productId === APP_STORE_PRODUCTS.yearly ? 'yearly' : null;
/** Apple's page for managing subscriptions (outside the app: opens the App Store or Settings). */
export const APP_STORE_MANAGE_URL = 'https://apps.apple.com/account/subscriptions';
