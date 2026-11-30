import { generateKeyPairSync, verify } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { apnsConfig, apnsPayload, providerToken, sendApns } from './apns';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const env = process.env;
afterEach(() => { delete env.APNS_KEY_ID; delete env.APNS_TEAM_ID; delete env.APPLE_TEAM_ID; delete env.APNS_PRIVATE_KEY; });

describe('apnsConfig', () => {
  it('needs the key id, a team id (APNS_TEAM_ID or APPLE_TEAM_ID) and the .p8 key, also pasted on one line', () => {
    expect(apnsConfig()).toBeNull();
    env.APNS_KEY_ID = 'ABC123DEFG'; env.APPLE_TEAM_ID = 'TEAM123456'; env.APNS_PRIVATE_KEY = pem.replace(/\n/g, '\\n');
    expect(apnsConfig()).toEqual({ keyId: 'ABC123DEFG', teamId: 'TEAM123456', key: pem.trim() });
  });
});

describe('providerToken', () => {
  it('is an ES256 JWT with the key id and team id, signed with the .p8 key, and reused while fresh', () => {
    const c = { keyId: 'ABC123DEFG', teamId: 'TEAM123456', key: pem };
    const now = Date.parse('2027-01-01T00:00:00Z');
    const t = providerToken(c, now);
    const [h, p, s] = t.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'ABC123DEFG' });
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({ iss: 'TEAM123456', iat: now / 1000 });
    expect(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true);
    expect(providerToken(c, now + 10 * 60_000)).toBe(t);
    expect(providerToken(c, now + 51 * 60_000)).not.toBe(t);
  });
});

describe('sendApns', () => {
  it('puts the alert under aps with the event link alongside', () => {
    expect(apnsPayload({ title: 'M5.1 · Chile', body: '40 km from you', url: '/app/quake/x', tag: 'quake-x' })).toEqual({
      aps: { alert: { title: 'M5.1 · Chile', body: '40 km from you' }, sound: 'default', 'thread-id': 'alerts', 'interruption-level': 'active' }, url: '/app/quake/x',
    });
  });
  it('marks urgent alerts Time Sensitive, uses the glance title, and threads tsunamis apart', () => {
    const p = apnsPayload({ title: 'M6.4 earthquake', glanceTitle: 'M6.4 earthquake · Near coast of Honshu', body: 'b', url: '/u', tag: 'quake-1', urgent: true });
    expect(p.aps.alert.title).toBe('M6.4 earthquake · Near coast of Honshu');
    expect(p.aps['interruption-level']).toBe('time-sensitive');
    expect(apnsPayload({ title: 't', body: 'b', url: '/u', tag: 'tsunami-ptwc-1', urgent: true }).aps['thread-id']).toBe('tsunami');
  });
  it('sends nothing without settings, and drops a token that is not an APNs token', async () => {
    const msg = { title: 't', body: 'b', url: '/app', tag: 't' };
    expect(await sendApns('a'.repeat(64), msg)).toBe('unconfigured');
    env.APNS_KEY_ID = 'ABC123DEFG'; env.APNS_TEAM_ID = 'TEAM123456'; env.APNS_PRIVATE_KEY = pem;
    expect(await sendApns('not-a-token', msg)).toBe('gone');
  });
});
