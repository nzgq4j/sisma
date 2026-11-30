import { NextResponse } from 'next/server';

// iOS universal links: lets https://sisma.io/app/... links (email sign-in links, shared events) open in the sisma iOS
// app (entitlement applinks:sisma.io, mobile/ios/App/App/App.entitlements). The app ID is the Apple Developer Team ID
// plus the bundle ID; the Team ID (Apple Developer → Membership, 10 characters, not secret) is set in Vercel as
// APPLE_TEAM_ID. Until it's set this answers 404 and links open in Safari. Apple's CDN caches it, so changes can take
// a day to reach phones. The Android counterpart is assetlinks.json.
export const dynamic = 'force-dynamic';

const BUNDLE_ID = 'io.sisma.app';

export function GET() {
  const team = (process.env.APPLE_TEAM_ID ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(team)) return NextResponse.json({}, { status: 404 });
  const appID = `${team}.${BUNDLE_ID}`;
  return NextResponse.json(
    { applinks: { details: [{ appIDs: [appID], components: [{ '/': '/app/*', comment: 'The web app: sign-in links and shared events' }] }] } },
    { headers: { 'Cache-Control': 'public, max-age=3600' } },
  );
}
