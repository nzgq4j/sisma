// POST /api/app-store/verify { jws } with Authorization: Bearer <Supabase access token>.
// Called by the iOS app after an App Store purchase or a restore, with the transaction Apple signed. The signature and
// Apple's certificate chain are checked (lib/app-store.ts), the transaction must carry this account (appAccountToken),
// then the plan is recorded. The client is never trusted for the plan.
import { NextResponse, type NextRequest } from 'next/server';
import { adminClient, userForRequest } from '@/lib/auth';
import { syncAppStore, verifyAppleJws, type AppStoreTransaction } from '@/lib/app-store';

export async function POST(req: NextRequest) {
  const db = adminClient(), user = await userForRequest(req);
  if (!db) return NextResponse.json({ error: 'billing_not_configured' }, { status: 501 });
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { jws } = (await req.json().catch(() => ({}))) as { jws?: unknown };
  if (typeof jws !== 'string' || !jws || jws.length > 20_000) return NextResponse.json({ error: 'bad_jws' }, { status: 400 });
  const v = verifyAppleJws<AppStoreTransaction>(jws);
  if (!v.ok) { console.error('app store verify: untrusted transaction', v.reason); return NextResponse.json({ error: 'bad_jws' }, { status: 400 }); }
  try {
    // The renewal state isn't in the transaction; Apple's notifications fill it in (auto-renew off, billing retry).
    const r = await syncAppStore(db, v.payload, null, user.id);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.error === 'no_account' ? 404 : 409 });
    return NextResponse.json({ plan: r.plan, status: r.status });
  } catch (e) {
    console.error('app store verify', e);
    return NextResponse.json({ error: 'store_unavailable' }, { status: 502 });
  }
}
