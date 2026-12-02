import { NextRequest, NextResponse } from 'next/server';

// POST /api/push/client-error { stage, message, platform, release } — a step reached while turning on notifications, or why it failed
// (lib/push-client.ts enablePush), written to the server log for diagnosis. No tokens or account details are sent or
// kept; each field is cut short. Nothing is stored.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { stage?: unknown; message?: unknown; platform?: unknown; release?: unknown };
  const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, n);
  console.error('push registration', JSON.stringify({ stage: clip(b.stage, 40), message: clip(b.message, 300), platform: clip(b.platform, 20), release: clip(b.release, 12), ua: clip(req.headers.get('user-agent'), 160) }));
  return new NextResponse(null, { status: 204 });
}
