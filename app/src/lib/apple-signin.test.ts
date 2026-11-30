import { generateKeyPairSync, verify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { appleSubject, clientSecret, exchangeAndStore, revokeAppleTokens } from './apple-signin';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const env = process.env;
const setKey = () => { env.APPLE_SIWA_KEY_ID = 'KEY1234567'; env.APPLE_TEAM_ID = 'TEAM123456'; env.APPLE_SIWA_PRIVATE_KEY = pem; };
afterEach(() => { delete env.APPLE_SIWA_KEY_ID; delete env.APPLE_TEAM_ID; delete env.APPLE_SIWA_PRIVATE_KEY; vi.unstubAllGlobals(); });

const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const appleUser = { id: 'u1', identities: [{ provider: 'apple', id: '001234.abcd', identity_data: { sub: '001234.abcd' } }] } as unknown as User;

/** A stand-in for the Supabase admin client that records apple_tokens writes. */
function fakeDb(row: { refresh_token: string } | null = null) {
  const calls: string[] = [];
  const db = { from: () => ({
    upsert: async (r: { user_id: string; refresh_token: string }) => { calls.push(`upsert ${r.user_id} ${r.refresh_token}`); return { error: null }; },
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }),
    delete: () => ({ eq: async (_: string, id: string) => { calls.push(`delete ${id}`); return { error: null }; } }),
  }) } as unknown as SupabaseClient;
  return { db, calls };
}

describe('clientSecret', () => {
  it('is an ES256 JWT for the app’s bundle ID, signed with the key, valid 5 minutes', () => {
    const now = Date.parse('2027-01-01T00:00:00Z');
    const [h, p, s] = clientSecret({ keyId: 'KEY1234567', teamId: 'TEAM123456', key: pem }, now).split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({ iss: 'TEAM123456', iat: now / 1000, exp: now / 1000 + 300, aud: 'https://appleid.apple.com', sub: 'io.sisma.app' });
    expect(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true);
  });
});

describe('exchangeAndStore', () => {
  it('stores the refresh token when Apple’s ID token is for the same Apple user and this app', async () => {
    setKey();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ refresh_token: 'rt1', id_token: jwt({ sub: '001234.abcd', aud: 'io.sisma.app' }) })));
    vi.stubGlobal('fetch', fetchMock);
    const { db, calls } = fakeDb();
    expect(await exchangeAndStore(db, appleUser, 'code1')).toBe('stored');
    expect(calls).toEqual(['upsert u1 rt1']);
    const body = new URLSearchParams(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(Object.fromEntries(body)).toMatchObject({ client_id: 'io.sisma.app', code: 'code1', grant_type: 'authorization_code' });
  });
  it('stores nothing for another Apple user, a non-Apple account or without a key', async () => {
    const { db, calls } = fakeDb();
    expect(await exchangeAndStore(db, appleUser, 'c')).toBe('unconfigured');
    setKey();
    expect(await exchangeAndStore(db, { id: 'u2', identities: [{ provider: 'google', id: 'g' }] } as unknown as User, 'c')).toBe('not_apple');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ refresh_token: 'rt2', id_token: jwt({ sub: 'someone.else', aud: 'io.sisma.app' }) }))));
    expect(await exchangeAndStore(db, appleUser, 'c')).toBe('mismatch');
    expect(calls).toEqual([]);
    expect(appleSubject(appleUser)).toBe('001234.abcd');
  });
});

describe('revokeAppleTokens', () => {
  it('revokes the stored refresh token with Apple, then forgets it', async () => {
    setKey();
    const fetchMock = vi.fn(async () => new Response(''));
    vi.stubGlobal('fetch', fetchMock);
    const { db, calls } = fakeDb({ refresh_token: 'rt1' });
    expect(await revokeAppleTokens(db, 'u1')).toBe('revoked');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://appleid.apple.com/auth/revoke');
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toMatchObject({ client_id: 'io.sisma.app', token: 'rt1', token_type_hint: 'refresh_token' });
    expect(calls).toEqual(['delete u1']);
  });
  it('does nothing for accounts without a stored token, and reports a failed revocation without throwing', async () => {
    expect(await revokeAppleTokens(fakeDb(null).db, 'u1')).toBe('none');
    setKey();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"invalid_client"}', { status: 400 })));
    expect(await revokeAppleTokens(fakeDb({ refresh_token: 'rt1' }).db, 'u1')).toBe('failed');
  });
});
