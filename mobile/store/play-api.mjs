// Shared by play-publish.mjs (store listing) and play-release.mjs (app releases): sign-in with a Google service account
// key and calls to the Google Play Developer API (Android Publisher v3). No dependencies: Node 18+.
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const PACKAGE = 'io.sisma.app';
const API = process.env.PLAY_API_ROOT || 'https://androidpublisher.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

export function fail(msg) { console.error(`\n✖ ${msg}`); process.exit(1); }
export const chars = s => [...s].length;
export const home = p => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);

/** Command-line flags and options. */
export function args(argv = process.argv.slice(2)) {
  return {
    flag: n => argv.includes(n),
    opt: n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; },
  };
}

// Google sign-in (service account → access token) ----------------------------------------------------------------------
/** The service account key: --key <file>, or PLAY_SERVICE_ACCOUNT_JSON / PLAY_SERVICE_ACCOUNT_JSON_B64. */
export function loadKey(keyPath) {
  let raw = null;
  if (keyPath) raw = readFileSync(home(keyPath), 'utf8');
  else if (process.env.PLAY_SERVICE_ACCOUNT_JSON) raw = process.env.PLAY_SERVICE_ACCOUNT_JSON;
  else if (process.env.PLAY_SERVICE_ACCOUNT_JSON_B64) raw = Buffer.from(process.env.PLAY_SERVICE_ACCOUNT_JSON_B64, 'base64').toString('utf8');
  if (!raw) fail('No key. Pass --key <service account .json file>.');
  let k;
  try { k = JSON.parse(raw); } catch { fail('The key is not valid JSON (use the .json file Google Cloud downloaded).'); }
  if (k.type !== 'service_account' || !k.client_email || !k.private_key) fail('The key is not a service account key.');
  return k;
}
const b64url = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
let TOKEN = '';
/** Signs a JWT with the key and exchanges it for an access token, used by api() from then on. */
export async function signIn(key) {
  const now = Math.floor(Date.now() / 1000), aud = key.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud, iat: now, exp: now + 3600 }))}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(key.private_key);
  const r = await fetch(aud, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) fail(`Google sign-in failed (${r.status}): ${j.error_description || j.error || 'no token'}`);
  TOKEN = j.access_token;
}

// API ------------------------------------------------------------------------------------------------------------------
/** One call under /applications/io.sisma.app. `upload: true` sends `body` (bytes) to the media upload endpoint. */
export async function api(method, path, { body, upload, contentType } = {}) {
  const url = `${API}/${upload ? 'upload/' : ''}androidpublisher/v3/applications/${PACKAGE}${path}${upload ? '?uploadType=media' : ''}`;
  const headers = { authorization: `Bearer ${TOKEN}` };
  if (body !== undefined && !upload) headers['content-type'] = 'application/json';
  if (upload) headers['content-type'] = contentType;
  const r = await fetch(url, { method, headers, body: upload ? body : body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  const j = text ? (() => { try { return JSON.parse(text); } catch { return { raw: text }; } })() : {};
  if (!r.ok) {
    const e = new Error(`${method} ${path} → ${r.status}: ${j.error?.message || j.raw || 'error'}`);
    e.status = r.status; throw e;
  }
  return j;
}
