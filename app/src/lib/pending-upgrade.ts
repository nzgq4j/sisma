// Upgrade chosen by a signed-out user: kept on this device while they sign in or create an account (including
// the round trip through Google or an email confirmation link), so checkout continues afterwards. Expires after an
// hour; cleared when they close sign-in without signing in.
import type { Billing } from './entitlements';

const KEY = 'sisma.pendingUpgrade';
const TTL_MS = 60 * 60 * 1000;

export function setPendingUpgrade(billing: Billing) {
  try { localStorage.setItem(KEY, JSON.stringify({ billing, at: Date.now() })); } catch { /* storage unavailable */ }
}

export function clearPendingUpgrade() {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

/** The pending choice if there is a fresh one, left in place. */
export function peekPendingUpgrade(now = Date.now()): Billing | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return null; }
  return parse(raw, now);
}

/** The pending choice if there is a fresh one; it is removed either way. */
export function takePendingUpgrade(now = Date.now()): Billing | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); localStorage.removeItem(KEY); } catch { return null; }
  return parse(raw, now);
}

function parse(raw: string | null, now: number): Billing | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { billing?: unknown; at?: unknown };
    const fresh = typeof v.at === 'number' && now - v.at >= 0 && now - v.at < TTL_MS;
    // 'monthly' may still be stored from before sisma+ became yearly only: it continues as yearly.
    return fresh && (v.billing === 'monthly' || v.billing === 'yearly') ? 'yearly' : null;
  } catch { return null; }
}

// A sisma+ time range (30 days or 1 year) chosen before upgrading: applied once the account has sisma+ (same one-hour
// window).
const RANGE_KEY = 'sisma.pendingRange';
export type PendingRange = '30d' | '1y';
export function setPendingRange(range: PendingRange) {
  try { localStorage.setItem(RANGE_KEY, JSON.stringify({ at: Date.now(), range })); } catch { /* storage unavailable */ }
}
/** The fresh range choice that was waiting, if any; it is removed either way. Entries from before 30 days needed
 *  sisma+ have no range: they were the year. */
export function takePendingRange(now = Date.now()): PendingRange | null {
  try {
    const raw = localStorage.getItem(RANGE_KEY);
    localStorage.removeItem(RANGE_KEY);
    const v = raw ? (JSON.parse(raw) as { at?: unknown; range?: unknown }) : null;
    if (!v || typeof v.at !== 'number' || now - v.at < 0 || now - v.at >= TTL_MS) return null;
    return v.range === '30d' ? '30d' : '1y';
  } catch { return null; }
}

// The automatic checkout after sign-up runs once per account on this device. Android can hand the app the same
// confirmation link again when it is reopened (its ?upgrade= is then stale), which used to start a purchase again
// without a tap.
const DONE_KEY = 'sisma.autoCheckoutDone';
const doneIds = (): string[] => { try { return JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[]; } catch { return []; } };

/** Whether this account's automatic checkout has already run on this device. */
export const autoCheckoutUsed = (userId: string) => doneIds().includes(userId);

/** Records that this account's automatic checkout has run (keeps the last 10 accounts). */
export function markAutoCheckout(userId: string) {
  try { localStorage.setItem(DONE_KEY, JSON.stringify([userId, ...doneIds().filter(x => x !== userId)].slice(0, 10))); } catch { /* storage unavailable */ }
}
