import { NextResponse } from 'next/server';

// GET /api/version → { id }: the release now serving sisma.io (the git commit it was built from, next.config.ts). An
// open app compares it with the release it was built from and reloads itself at a quiet moment when a newer one is
// live (components/UpdateCheck.tsx). null when the build has no commit.
export const dynamic = 'force-dynamic';

export function GET() {
  const id = process.env.NEXT_PUBLIC_RELEASE || null;
  return NextResponse.json({ id }, { headers: { 'cache-control': 'no-store' } });
}
