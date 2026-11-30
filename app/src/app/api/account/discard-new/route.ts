import { NextRequest, NextResponse } from 'next/server';
import { adminClient, userForRequest } from '@/lib/auth';
import { justCreatedBySocial } from '@/lib/new-account';
import { revokeAppleTokens } from '@/lib/apple-signin';

// POST /api/account/discard-new (Authorization: Bearer <access token>) — removes an account that Google or Apple sign-in has
// just created, when the user answers "Use a different account" (lib/new-account.ts). Only an account created moments ago,
// with Google or Apple as its only sign-in method, never signed in again and with no subscription; anything else is refused, so
// an existing account can never be removed this way. Removal cascades as for DELETE /api/account.
export async function POST(req: NextRequest) {
  const db = adminClient();
  if (!db) return NextResponse.json({ error: 'accounts_not_configured' }, { status: 501 });
  const user = await userForRequest(req);
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!justCreatedBySocial(user, Date.now())) return NextResponse.json({ error: 'not_new' }, { status: 409 });
  const { data: p } = await db.from('profiles').select('subscription_status, stripe_customer_id, play_purchase_token, complimentary, is_admin').eq('id', user.id).maybeSingle();
  if (p && (p.subscription_status || p.stripe_customer_id || p.play_purchase_token || p.complimentary || p.is_admin)) {
    return NextResponse.json({ error: 'not_new' }, { status: 409 });
  }
  await revokeAppleTokens(db, user.id); // a just-created Apple account: revoke what Apple issued for it
  const { error } = await db.auth.admin.deleteUser(user.id);
  if (error) return NextResponse.json({ error: 'delete_failed' }, { status: 500 });
  return NextResponse.json({ deleted: true });
}
