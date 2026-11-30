// Server-only: push to the iOS app through Apple Push Notification service (APNs), HTTP/2 with token-based auth.
// The app registers with @capacitor/push-notifications, which on iOS gives the APNs device token (hex), saved as
// kind 'apns'. Settings (Vercel, never in the app): APNS_KEY_ID and APNS_PRIVATE_KEY (the .p8 key from Apple Developer
// → Keys, with Apple Push Notifications service), and the Team ID in APNS_TEAM_ID (or APPLE_TEAM_ID). docs/ios-setup.md
// Builds run from Xcode register with APNs' development service, TestFlight and App Store builds with production: a
// token is sent to production first and, if APNs says it belongs to the other one, to development.
import { connect, type ClientHttp2Session } from 'node:http2';
import { createPrivateKey, sign } from 'node:crypto';
import type { PushMessage } from './message';

export type ApnsResult = 'ok' | 'gone' | 'error' | 'unconfigured';
const TOPIC = 'io.sisma.app';
const HOSTS = { production: 'https://api.push.apple.com', development: 'https://api.sandbox.push.apple.com' } as const;

interface ApnsConfig { keyId: string; teamId: string; key: string }
export function apnsConfig(): ApnsConfig | null {
  const keyId = process.env.APNS_KEY_ID?.trim(), teamId = (process.env.APNS_TEAM_ID || process.env.APPLE_TEAM_ID)?.trim();
  // Vercel keeps line breaks in multi-line values; a key pasted on one line with \n is accepted too.
  const key = process.env.APNS_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  return keyId && teamId && key?.includes('PRIVATE KEY') ? { keyId, teamId, key } : null;
}

/** The provider token: an ES256 JWT, reused for 50 minutes (Apple: refresh at most every 20, valid for 60). */
let jwt: { value: string; expires: number; keyId: string } | null = null;
export function providerToken(c: ApnsConfig, now = Date.now()): string {
  if (jwt && jwt.keyId === c.keyId && jwt.expires > now) return jwt.value;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'ES256', kid: c.keyId })}.${b64({ iss: c.teamId, iat: Math.floor(now / 1000) })}`;
  const sig = sign('sha256', Buffer.from(unsigned), { key: createPrivateKey(c.key), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  jwt = { value: `${unsigned}.${sig}`, expires: now + 50 * 60_000, keyId: c.keyId };
  return jwt.value;
}

/**
 * The notification as APNs expects it: Apple's keys under aps, the event link alongside (read on tap). iPhone mirrors
 * it to a paired Apple Watch. Strong earthquakes and tsunami alerts are Time Sensitive (they break through Focus and
 * notification summaries; the app has the Time Sensitive Notifications entitlement); the rest are 'active', the default.
 * Earthquakes and tsunamis are grouped in separate threads.
 */
export function apnsPayload(msg: PushMessage) {
  return {
    aps: {
      alert: { title: msg.glanceTitle ?? msg.title, body: msg.body }, sound: 'default',
      'thread-id': msg.tag.startsWith('tsunami-') ? 'tsunami' : 'alerts', 'interruption-level': msg.urgent ? 'time-sensitive' : 'active',
    },
    url: msg.url,
  };
}

const sessions = new Map<string, ClientHttp2Session>();
function session(host: string): ClientHttp2Session {
  const s = sessions.get(host);
  if (s && !s.closed && !s.destroyed) return s;
  const fresh = connect(host);
  fresh.on('error', () => sessions.delete(host));
  fresh.on('close', () => sessions.delete(host));
  fresh.unref(); // never keep the function alive just for an idle connection
  sessions.set(host, fresh);
  return fresh;
}

function post(host: string, token: string, auth: string, body: string, collapseId: string): Promise<{ status: number; reason?: string }> {
  return new Promise(resolve => {
    let req;
    try {
      req = session(host).request({
        ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${auth}`,
        'apns-topic': TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + 3600), 'apns-collapse-id': collapseId.slice(0, 64),
      });
    } catch { resolve({ status: 0 }); return; }
    let status = 0, data = '';
    const timer = setTimeout(() => { req.close(); resolve({ status: 0, reason: 'timeout' }); }, 10_000);
    req.on('response', h => { status = Number(h[':status']); });
    req.setEncoding('utf8');
    req.on('data', d => { data += d; });
    req.on('end', () => { clearTimeout(timer); let reason: string | undefined; try { reason = (JSON.parse(data) as { reason?: string }).reason; } catch { /* empty body on 200 */ } resolve({ status, reason }); });
    req.on('error', () => { clearTimeout(timer); resolve({ status: 0 }); });
    req.end(body);
  });
}

/** Sends one alert to an iOS device. 'gone': APNs says the token is no longer valid (the app was removed). */
export async function sendApns(token: string, msg: PushMessage): Promise<ApnsResult> {
  const c = apnsConfig();
  if (!c) return 'unconfigured';
  if (!/^[0-9a-f]{64,200}$/i.test(token)) return 'gone';
  let auth: string;
  try { auth = providerToken(c); } catch (e) { console.error('apns key', String((e as Error)?.message ?? e)); return 'unconfigured'; }
  const body = JSON.stringify(apnsPayload(msg));
  let r = await post(HOSTS.production, token, auth, body, msg.tag);
  // A development build's token (run from Xcode): production answers BadDeviceToken.
  if (r.status === 400 && r.reason === 'BadDeviceToken') r = await post(HOSTS.development, token, auth, body, msg.tag);
  if (r.status === 200) return 'ok';
  if (r.status === 410 || (r.status === 400 && (r.reason === 'BadDeviceToken' || r.reason === 'DeviceTokenNotForTopic'))) return 'gone';
  if (r.status === 403) console.error('apns refused the provider token', r.reason); // key, key id or team id wrong
  return 'error';
}
