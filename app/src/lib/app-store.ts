// App Store in-app purchase for the iOS app (StoreKit 2 through @capgo/native-purchases; docs/ios-setup.md, step 3).
// The app sends the transaction Apple signed (JWS) to POST /api/app-store/verify; Apple's App Store Server
// Notifications V2 reach POST /api/app-store/notifications. Both are verified here against Apple's certificate chain,
// so no Apple API key is needed: the signature, the chain up to Apple Root CA - G3 (pinned by fingerprint), and Apple's
// marker extensions on the intermediate and signing certificates. The client is never trusted for the plan.
import { X509Certificate, verify as verifySignature } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Billing } from './entitlements';
import { APP_STORE_BUNDLE_ID, appStoreProduct as appStoreBilling } from './app-store-config';

export const APP_STORE = { bundleId: APP_STORE_BUNDLE_ID };

/** SHA-256 fingerprint of "Apple Root CA - G3" (apple.com/certificateauthority; same value as the MIT-licensed
 *  app-store-server-api package's APPLE_ROOT_CA_G3_FINGERPRINT). */
export const APPLE_ROOT_CA_G3_FINGERPRINT = '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79';
// DER of the OIDs Apple puts on the certificates that sign App Store data: 1.2.840.113635.100.6.11.1 (signing
// certificate) and 1.2.840.113635.100.6.2.1 (intermediate, Apple Worldwide Developer Relations).
const LEAF_OID = Buffer.from('060a2a864886f76364060b01', 'hex');
const INTERMEDIATE_OID = Buffer.from('060a2a864886f76364060201', 'hex');

/** The decoded payload of a JWS signed by the App Store, or null with the reason when it can't be trusted. */
export function verifyAppleJws<T>(jws: string, now = Date.now(), rootFingerprint = APPLE_ROOT_CA_G3_FINGERPRINT): { ok: true; payload: T } | { ok: false; reason: string } {
  const parts = typeof jws === 'string' ? jws.split('.') : [];
  if (parts.length !== 3) return { ok: false, reason: 'not a JWS' };
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()) as { alg?: string; x5c?: string[] };
    if (header.alg !== 'ES256') return { ok: false, reason: `unexpected alg ${header.alg}` };
    if (!Array.isArray(header.x5c) || header.x5c.length !== 3) return { ok: false, reason: 'expected 3 certificates in x5c' };
    const certs = header.x5c.map(c => new X509Certificate(Buffer.from(c, 'base64')));
    for (const c of certs) {
      if (Date.parse(c.validFrom) > now || Date.parse(c.validTo) < now) return { ok: false, reason: 'certificate outside its validity period' };
    }
    for (let i = 0; i < certs.length - 1; i++) {
      if (!certs[i].checkIssued(certs[i + 1]) || !certs[i].verify(certs[i + 1].publicKey)) return { ok: false, reason: `certificate ${i} not issued by the next` };
    }
    if (certs[2].fingerprint256 !== rootFingerprint) return { ok: false, reason: 'root is not Apple Root CA - G3' };
    if (!certs[0].raw.includes(LEAF_OID)) return { ok: false, reason: 'signing certificate lacks the App Store marker' };
    if (!certs[1].raw.includes(INTERMEDIATE_OID)) return { ok: false, reason: 'intermediate certificate lacks the Apple WWDR marker' };
    const ok = verifySignature('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key: certs[0].publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(parts[2], 'base64url'));
    if (!ok) return { ok: false, reason: 'bad signature' };
    return { ok: true, payload: JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as T };
  } catch (e) {
    return { ok: false, reason: `check failed: ${String((e as Error)?.message ?? e)}` };
  }
}

/** JWSTransactionDecodedPayload (the fields used here). Dates are milliseconds since 1970. */
export interface AppStoreTransaction {
  transactionId: string; originalTransactionId: string; bundleId: string; productId: string;
  purchaseDate?: number; expiresDate?: number; revocationDate?: number; appAccountToken?: string;
  environment?: 'Production' | 'Sandbox' | string; type?: string;
  /** 1 introductory offer (the free trial), 2 promotional, 3 offer code, 4 win-back. */
  offerType?: number; offerDiscountType?: 'FREE_TRIAL' | 'PAY_AS_YOU_GO' | 'PAY_UP_FRONT' | string;
}
/** JWSRenewalInfoDecodedPayload (the fields used here). */
export interface AppStoreRenewal {
  originalTransactionId?: string; autoRenewStatus?: 0 | 1; isInBillingRetryPeriod?: boolean; gracePeriodExpiresDate?: number;
}

export interface AppStorePatch {
  plan: 'plus' | 'free'; subscription_status: string; billing_interval: Billing; current_period_end: string | null;
  cancel_at_period_end: boolean; trial_ends_at: string | null;
}

/** The profile columns for an App Store subscription, in the same terms as Stripe's statuses. */
export function appStorePatch(tx: AppStoreTransaction, renewal: AppStoreRenewal | null, now = Date.now()): AppStorePatch {
  const expires = tx.expiresDate ?? 0;
  const trial = tx.offerType === 1 && tx.offerDiscountType === 'FREE_TRIAL';
  let status: string;
  if (tx.revocationDate) status = 'canceled'; // refunded or revoked by Apple
  else if (expires > now) status = trial ? 'trialing' : 'active';
  else if (renewal?.isInBillingRetryPeriod && (renewal.gracePeriodExpiresDate ?? 0) > now) status = 'past_due'; // grace period
  else status = 'canceled';
  const live = ['trialing', 'active', 'past_due'].includes(status);
  const end = expires ? new Date(expires).toISOString() : null;
  return {
    plan: live ? 'plus' : 'free',
    subscription_status: status,
    billing_interval: appStoreBilling(tx.productId) ?? 'yearly', // the only plan sold
    current_period_end: end,
    cancel_at_period_end: renewal?.autoRenewStatus === 0,
    trial_ends_at: status === 'trialing' ? end : null,
  };
}

export type AppStoreSync = { ok: true; userId: string; plan: 'plus' | 'free'; status: string }
  | { ok: false; error: 'bad_jws' | 'wrong_app' | 'wrong_product' | 'account_mismatch' | 'in_use' | 'no_account' };

interface ProfileRow { id: string; billing_source: string | null; subscription_status: string | null; app_store_original_transaction_id: string | null }
const LIVE = ['trialing', 'active', 'past_due'];

/**
 * Records a verified App Store transaction on an account. With `userId` (the app reporting its own purchase) the
 * transaction must carry that account as its appAccountToken and must not belong to another account; without it (a
 * notification from Apple) the account is found from the original transaction id, then the appAccountToken.
 */
export async function syncAppStore(db: SupabaseClient, tx: AppStoreTransaction, renewal: AppStoreRenewal | null, userId?: string, now = Date.now()): Promise<AppStoreSync> {
  if (tx.bundleId !== APP_STORE.bundleId) return { ok: false, error: 'wrong_app' };
  if (!appStoreBilling(tx.productId)) return { ok: false, error: 'wrong_product' };
  const cols = 'id, billing_source, subscription_status, app_store_original_transaction_id';
  const token = tx.appAccountToken?.toLowerCase() ?? null;
  let profile: ProfileRow | null = null;
  if (userId) {
    if (token !== userId.toLowerCase()) return { ok: false, error: 'account_mismatch' };
    const other = await db.from('profiles').select('id').eq('app_store_original_transaction_id', tx.originalTransactionId).neq('id', userId).limit(1).maybeSingle();
    if (other.data) return { ok: false, error: 'in_use' };
    profile = (await db.from('profiles').select(cols).eq('id', userId).maybeSingle()).data as ProfileRow | null;
  } else {
    profile = (await db.from('profiles').select(cols).eq('app_store_original_transaction_id', tx.originalTransactionId).limit(1).maybeSingle()).data as ProfileRow | null;
    if (!profile && token && /^[0-9a-f-]{36}$/.test(token)) profile = (await db.from('profiles').select(cols).eq('id', token).maybeSingle()).data as ProfileRow | null;
  }
  if (!profile) return { ok: false, error: 'no_account' };

  const patch = appStorePatch(tx, renewal, now);
  // An App Store subscription that has ended does not switch off a Stripe or Google Play subscription still running.
  const otherRunning = !!profile.billing_source && profile.billing_source !== 'app_store' && LIVE.includes(profile.subscription_status ?? '');
  if (patch.plan === 'free' && otherRunning) {
    await db.from('profiles').update({ app_store_original_transaction_id: tx.originalTransactionId }).eq('id', profile.id);
    return { ok: true, userId: profile.id, plan: 'plus', status: profile.subscription_status ?? 'active' };
  }
  const { error } = await db.from('profiles').update({ ...patch, app_store_original_transaction_id: tx.originalTransactionId, billing_source: 'app_store' }).eq('id', profile.id);
  if (error) throw new Error('profile update failed');
  return { ok: true, userId: profile.id, plan: patch.plan, status: patch.subscription_status };
}

/** App Store Server Notifications V2: the decoded signedPayload (the fields used here). */
export interface AppStoreNotification {
  notificationType?: string; subtype?: string; notificationUUID?: string;
  data?: { bundleId?: string; environment?: string; signedTransactionInfo?: string; signedRenewalInfo?: string };
}
