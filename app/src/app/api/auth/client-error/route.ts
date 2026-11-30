import { NextRequest, NextResponse } from 'next/server';

// POST /api/auth/client-error { code, message, native } — a Google sign-in error from the app (lib/oauth.ts
// reportOAuthError), written to the server log for diagnosis. No account details are sent or kept; each field is cut
// short. Nothing is stored.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { code?: unknown; message?: unknown; native?: unknown };
  const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, n);
  console.error('google sign-in error', JSON.stringify({ code: clip(b.code, 40), message: clip(b.message, 300), native: b.native === true, ua: clip(req.headers.get('user-agent'), 160) }));
  return new NextResponse(null, { status: 204 });
}
