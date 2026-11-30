import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sign, X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { appStorePatch, verifyAppleJws, type AppStoreTransaction } from './app-store';

const dir = join(__dirname, '__fixtures__', 'app-store');
const b64 = (n: string) => readFileSync(join(dir, `${n}.b64`), 'utf8').trim();
const key = (n: string) => readFileSync(join(dir, `${n}.key.pem`), 'utf8');
const ROOT_FP = new X509Certificate(Buffer.from(b64('root'), 'base64')).fingerprint256;
const NOW = Date.parse('2027-06-01T00:00:00Z');

/** A JWS like the App Store's: ES256, x5c = [signing, intermediate, root]. */
function jws(payload: object, signer = 'leaf', chain = [signer, 'inter', 'root']) {
  const head = Buffer.from(JSON.stringify({ alg: 'ES256', x5c: chain.map(b64) })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: key(signer), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}

const tx: AppStoreTransaction = {
  transactionId: '2000000000000001', originalTransactionId: '2000000000000000', bundleId: 'io.sisma.app', productId: 'sisma_yearly',
  appAccountToken: '3a41367b-ad7c-4705-9a35-66c9f455cab2', expiresDate: NOW + 86_400_000, environment: 'Sandbox',
};

describe('verifyAppleJws', () => {
  it('accepts a payload signed through the pinned chain with the App Store markers', () => {
    const r = verifyAppleJws<AppStoreTransaction>(jws(tx), NOW, ROOT_FP);
    expect(r).toEqual({ ok: true, payload: tx });
  });
  it('refuses Apple’s real root fingerprint for a test chain, a changed payload, and a signer without the marker', () => {
    expect(verifyAppleJws(jws(tx), NOW).ok).toBe(false); // default: Apple Root CA - G3
    const [h, , s] = jws(tx).split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...tx, productId: 'other' })).toString('base64url')}.${s}`;
    expect(verifyAppleJws(forged, NOW, ROOT_FP)).toEqual({ ok: false, reason: 'bad signature' });
    expect(verifyAppleJws(jws(tx, 'plain'), NOW, ROOT_FP)).toEqual({ ok: false, reason: 'signing certificate lacks the App Store marker' });
  });
  it('refuses a broken chain, an expired chain and anything that is not a JWS', () => {
    expect(verifyAppleJws(jws(tx, 'leaf', ['leaf', 'root', 'inter']), NOW, ROOT_FP).ok).toBe(false);
    expect(verifyAppleJws(jws(tx), Date.parse('2040-01-01T00:00:00Z'), ROOT_FP)).toEqual({ ok: false, reason: 'certificate outside its validity period' });
    expect(verifyAppleJws('nope', NOW, ROOT_FP).ok).toBe(false);
  });
});

describe('appStorePatch', () => {
  it('maps trial, active, grace period, ended and refunded subscriptions', () => {
    expect(appStorePatch({ ...tx, offerType: 1, offerDiscountType: 'FREE_TRIAL' }, null, NOW)).toMatchObject({ plan: 'plus', subscription_status: 'trialing', trial_ends_at: new Date(NOW + 86_400_000).toISOString() });
    expect(appStorePatch(tx, { autoRenewStatus: 0 }, NOW)).toMatchObject({ plan: 'plus', subscription_status: 'active', cancel_at_period_end: true, trial_ends_at: null });
    const ended = { ...tx, expiresDate: NOW - 1000 };
    expect(appStorePatch(ended, { isInBillingRetryPeriod: true, gracePeriodExpiresDate: NOW + 1000 }, NOW)).toMatchObject({ plan: 'plus', subscription_status: 'past_due' });
    expect(appStorePatch(ended, null, NOW)).toMatchObject({ plan: 'free', subscription_status: 'canceled' });
    expect(appStorePatch({ ...tx, revocationDate: NOW - 1 }, null, NOW)).toMatchObject({ plan: 'free', subscription_status: 'canceled' });
  });
});
