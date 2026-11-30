// POST /api/app-store/notifications — App Store Server Notifications V2 (App Store Connect → App Information → App Store
// Server Notifications: Production and Sandbox URL https://sisma.io/api/app-store/notifications). Renewals, expiry,
// auto-renew switched off, billing retry, refunds. The signed payload and the signed transaction and renewal inside it
// are checked against Apple's certificate chain (lib/app-store.ts); anything else is refused.
import { NextResponse, type NextRequest } from 'next/server';
import { adminClient } from '@/lib/auth';
import { APP_STORE, syncAppStore, verifyAppleJws, type AppStoreNotification, type AppStoreRenewal, type AppStoreTransaction } from '@/lib/app-store';

export async function POST(req: NextRequest) {
  const db = adminClient();
  if (!db) return NextResponse.json({ error: 'billing_not_configured' }, { status: 501 });
  const { signedPayload } = (await req.json().catch(() => ({}))) as { signedPayload?: unknown };
  if (typeof signedPayload !== 'string' || signedPayload.length > 100_000) return NextResponse.json({ error: 'bad_payload' }, { status: 400 });
  const n = verifyAppleJws<AppStoreNotification>(signedPayload);
  if (!n.ok) { console.error('app store notification: untrusted payload', n.reason); return NextResponse.json({ error: 'bad_payload' }, { status: 400 }); }
  const { notificationType, subtype, data } = n.payload;
  // TEST notifications (App Store Connect's "Request a Test Notification") carry no transaction.
  if (notificationType === 'TEST' || !data?.signedTransactionInfo) return NextResponse.json({ received: true, type: notificationType });
  if (data.bundleId && data.bundleId !== APP_STORE.bundleId) return NextResponse.json({ received: true, matched: false });
  const tx = verifyAppleJws<AppStoreTransaction>(data.signedTransactionInfo);
  if (!tx.ok) { console.error('app store notification: untrusted transaction', tx.reason); return NextResponse.json({ error: 'bad_payload' }, { status: 400 }); }
  const renewal = data.signedRenewalInfo ? verifyAppleJws<AppStoreRenewal>(data.signedRenewalInfo) : null;
  try {
    const r = await syncAppStore(db, tx.payload, renewal?.ok ? renewal.payload : null);
    if (!r.ok) console.warn('app store notification not applied', notificationType, subtype, r.error);
    // 200 either way: Apple retries non-200 answers, and an unknown account won't appear by retrying.
    return NextResponse.json({ received: true, applied: r.ok });
  } catch (e) {
    console.error('app store notification', notificationType, e);
    return NextResponse.json({ error: 'store_unavailable' }, { status: 500 }); // Apple retries
  }
}
