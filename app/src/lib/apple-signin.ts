// Server-only: Sign in with Apple tokens, so that deleting an account also revokes the app's access to the person's
// Apple Account (App Store Review Guideline 5.1.1(v); Apple's REST API).
// - At sign-in, the iOS app sends Apple's one-time authorization code (POST /api/auth/apple-token); it is exchanged
//   here for a refresh token, which is kept in apple_tokens (server-only table).
// - On account deletion (DELETE /api/account, POST /api/account/discard-new) the refresh token is revoked.
// Settings (Vercel): a key with Sign in with Apple enabled — APPLE_SIWA_KEY_ID and APPLE_SIWA_PRIVATE_KEY, or the APNs
// key (APNS_KEY_ID, APNS_PRIVATE_KEY) if Sign in with Apple is also ticked on it — and the Team ID (APPLE_TEAM_ID or
// APNS_TEAM_ID). The client id is the app's bundle ID, as native sign-in uses it. docs/ios-setup.md
import { createPrivateKey, sign } from 'node:crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';

const APPLE = 'https://appleid.apple.com';
export const SIWA_CLIENT_ID = 'io.sisma.app';

interface SiwaConfig { keyId: string; teamId: string; key: string }
export function siwaConfig(): SiwaConfig | null {
  const keyId = (process.env.APPLE_SIWA_KEY_ID || process.env.APNS_KEY_ID)?.trim();
  const key = (process.env.APPLE_SIWA_PRIVATE_KEY || process.env.APNS_PRIVATE_KEY)?.replace(/\\n/g, '\n').trim();
  const teamId = (process.env.APPLE_TEAM_ID || process.env.APNS_TEAM_ID)?.trim();
  return keyId && teamId && key?.includes('PRIVATE KEY') ? { keyId, teamId, key } : null;
}

/** The client secret Apple's token and revoke endpoints expect: an ES256 JWT signed with the key, valid 5 minutes. */
export function clientSecret(c: SiwaConfig, now = Date.now()): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(now / 1000);
  const unsigned = `${b64({ alg: 'ES256', kid: c.keyId })}.${b64({ iss: c.teamId, iat, exp: iat + 300, aud: APPLE, sub: SIWA_CLIENT_ID })}`;
  const sig = sign('sha256', Buffer.from(unsigned), { key: createPrivateKey(c.key), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${unsigned}.${sig}`;
}

/** The Apple user id (the `sub` Apple gives this person) of an account that has Sign in with Apple, or null. */
export function appleSubject(user: Pick<User, 'identities'>): string | null {
  const id = user.identities?.find(i => i.provider === 'apple');
  return (id?.identity_data?.sub as string | undefined) ?? id?.id ?? null;
}

const decode = (jwt: string) => { try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()) as { sub?: string; aud?: string }; } catch { return null; } };

export type ExchangeResult = 'stored' | 'unconfigured' | 'not_apple' | 'mismatch' | 'rejected' | 'error';

/**
 * Exchanges the app's authorization code for a refresh token and stores it for the account, if the code was issued to
 * the same Apple user the account signed in with. The answer comes straight from Apple over TLS, so its ID token is
 * read without re-checking the signature.
 */
export async function exchangeAndStore(db: SupabaseClient, user: User, code: string): Promise<ExchangeResult> {
  const c = siwaConfig();
  if (!c) return 'unconfigured';
  const subject = appleSubject(user);
  if (!subject) return 'not_apple';
  try {
    const r = await fetch(`${APPLE}/auth/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: SIWA_CLIENT_ID, client_secret: clientSecret(c), code, grant_type: 'authorization_code' }),
    });
    const j = (await r.json().catch(() => ({}))) as { refresh_token?: string; id_token?: string; error?: string };
    if (!r.ok || !j.refresh_token) { console.error('apple token exchange', r.status, j.error); return 'rejected'; }
    const claims = j.id_token ? decode(j.id_token) : null;
    if (!claims || claims.sub !== subject || claims.aud !== SIWA_CLIENT_ID) return 'mismatch';
    const { error } = await db.from('apple_tokens').upsert({ user_id: user.id, refresh_token: j.refresh_token, updated_at: new Date().toISOString() });
    if (error) { console.error('apple token store', error.message); return 'error'; }
    return 'stored';
  } catch (e) {
    console.error('apple token exchange', String((e as Error)?.message ?? e));
    return 'error';
  }
}

/**
 * Revokes the account's stored Apple refresh token (before the account is deleted). Never throws: a failed revocation
 * is logged and the deletion goes ahead (the row goes with the account).
 */
export async function revokeAppleTokens(db: SupabaseClient, userId: string): Promise<'revoked' | 'none' | 'unconfigured' | 'failed'> {
  const { data } = await db.from('apple_tokens').select('refresh_token').eq('user_id', userId).maybeSingle();
  if (!data?.refresh_token) return 'none';
  const c = siwaConfig();
  if (!c) { console.error('apple revoke: no Sign in with Apple key configured'); return 'unconfigured'; }
  try {
    const r = await fetch(`${APPLE}/auth/revoke`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: SIWA_CLIENT_ID, client_secret: clientSecret(c), token: data.refresh_token, token_type_hint: 'refresh_token' }),
    });
    if (!r.ok) { console.error('apple revoke', r.status, await r.text().catch(() => '')); return 'failed'; }
    await db.from('apple_tokens').delete().eq('user_id', userId);
    return 'revoked';
  } catch (e) {
    console.error('apple revoke', String((e as Error)?.message ?? e));
    return 'failed';
  }
}
