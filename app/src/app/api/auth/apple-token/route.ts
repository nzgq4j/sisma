// POST /api/auth/apple-token { code } with Authorization: Bearer <Supabase access token>.
// Called by the iOS app right after Sign in with Apple, with Apple's one-time authorization code: the server exchanges
// it for a refresh token, kept only so that deleting the account can revoke it (lib/apple-signin.ts).
import { NextResponse, type NextRequest } from 'next/server';
import { adminClient, userForRequest } from '@/lib/auth';
import { exchangeAndStore } from '@/lib/apple-signin';

export async function POST(req: NextRequest) {
  const db = adminClient(), user = await userForRequest(req);
  if (!db) return NextResponse.json({ error: 'accounts_not_configured' }, { status: 501 });
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { code } = (await req.json().catch(() => ({}))) as { code?: unknown };
  if (typeof code !== 'string' || !code || code.length > 1000) return NextResponse.json({ error: 'bad_code' }, { status: 400 });
  const r = await exchangeAndStore(db, user, code);
  return NextResponse.json({ result: r }, { status: r === 'stored' ? 200 : r === 'unconfigured' ? 501 : r === 'error' ? 502 : 409 });
}
