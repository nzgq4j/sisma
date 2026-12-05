#!/usr/bin/env node
// Google Play store listing publisher: updates the store listing text and replaces the screenshots and feature graphic
// for every language, through the Google Play Developer API (Android Publisher v3, "edits"). No dependencies: Node 18+.
//
// Dry run first (the default): it opens an edit, compares what is live with what would be sent, prints the differences,
// then throws the edit away. Nothing changes on Google Play until you run it again with --apply.
//
//   node mobile/store/play-publish.mjs --key ~/Downloads/io-sisma-app-XXXX.json --images ~/Downloads/2026-12-03
//   node mobile/store/play-publish.mjs --key … --images … --apply
//
// Options
//   --key <file>          Service account key (JSON). Or set PLAY_SERVICE_ACCOUNT_JSON (the JSON) or
//                         PLAY_SERVICE_ACCOUNT_JSON_B64 (the JSON in base64).
//   --images <dir>        Folder with one folder per language: <lang>/feature-graphic.jpg and <lang>/phone,
//                         <lang>/tablet-7in, <lang>/tablet-10in (the Drive "play store listing/<date>" folder, or
//                         mobile/store/out/store from compose-store.mjs). Default: mobile/store/out/store.
//   --only en,es          Only these languages (codes as in the folder names: en es ja id tr it pt zh fr de).
//   --no-text             Leave the text alone.        --no-images   Leave the images alone.
//   --en-title-from-file  Also change the English app name to the one in listing.md (by default the live English
//                         name is kept). Other languages take the app name from their listings/<lang>.md.
//   --apply               Make the changes and commit the edit (Google then reviews the listing as usual).
//   --check               Only check the text and images on this computer; no network, no key needed.
//
// Text comes from mobile/store/listing.md (English) and mobile/store/listings/<lang>.md: the sections "App name",
// "Short description" and "Full description". Release notes are not part of the store listing and are not touched.
// The service account needs only the "store presence" permission for sisma in Play Console (Users and permissions).
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const PACKAGE = 'io.sisma.app';
const API = process.env.PLAY_API_ROOT || 'https://androidpublisher.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const STORE = dirname(fileURLToPath(import.meta.url));
const LANGS = ['en', 'es', 'ja', 'id', 'tr', 'it', 'pt', 'zh', 'fr', 'de'];
/** Image folders in the zips / Drive → the API's image types. */
const IMAGE_TYPES = [['phone', 'phoneScreenshots'], ['tablet-7in', 'sevenInchScreenshots'], ['tablet-10in', 'tenInchScreenshots']];
const LIMITS = { title: 30, shortDescription: 80, fullDescription: 4000 };

// Arguments ------------------------------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = n => argv.includes(n);
const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const home = p => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
const APPLY = flag('--apply'), CHECK = flag('--check'), TEXT = !flag('--no-text'), IMAGES = !flag('--no-images');
const EN_TITLE = flag('--en-title-from-file');
const ONLY = opt('--only') ? opt('--only').split(',').map(s => s.trim()) : LANGS;
const IMAGE_DIR = resolve(home(opt('--images')) || join(STORE, 'out', 'store'));
for (const l of ONLY) if (!LANGS.includes(l)) fail(`Unknown language "${l}". Use: ${LANGS.join(', ')}`);

function fail(msg) { console.error(`\n✖ ${msg}`); process.exit(1); }
const chars = s => [...s].length;

// Listing text ---------------------------------------------------------------------------------------------------------
/** The sections of a listing file and its Play locale code from the first line, e.g. "(es-ES)". */
function readListing(lang) {
  const file = lang === 'en' ? join(STORE, 'listing.md') : join(STORE, 'listings', `${lang}.md`);
  const md = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const locale = (md.split('\n')[0].match(/\(([A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?)\)/) || [])[1];
  if (!locale) fail(`${file}: no locale code like (es-ES) on the first line`);
  const sections = {};
  let cur = null;
  for (const line of md.split('\n')) {
    const h = line.match(/^## (.*)$/);
    if (h) { cur = h[1].replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase(); sections[cur] = []; continue; }
    if (cur) sections[cur].push(line);
  }
  const body = name => {
    const lines = sections[name];
    if (!lines) fail(`${file}: no "## ${name}" section`);
    return lines.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
  };
  const title = body('app name').split('\n').find(l => l.trim()).trim();
  return { file, locale, title, shortDescription: body('short description').trim(), fullDescription: body('full description') };
}

// Images ---------------------------------------------------------------------------------------------------------------
/** The image files for one language, by API image type. */
function readImages(lang) {
  const dir = join(IMAGE_DIR, lang);
  if (!existsSync(dir)) fail(`No image folder for "${lang}": ${dir}`);
  const jpg = f => /\.(jpe?g|png)$/i.test(f);
  const out = {};
  const fg = readdirSync(dir).find(f => /^feature-graphic\.(jpe?g|png)$/i.test(f));
  if (!fg) fail(`${dir}: no feature-graphic.jpg`);
  out.featureGraphic = [join(dir, fg)];
  for (const [folder, type] of IMAGE_TYPES) {
    const d = join(dir, folder);
    if (!existsSync(d)) fail(`${dir}: no ${folder} folder`);
    const files = readdirSync(d).filter(jpg).sort().map(f => join(d, f));
    if (files.length < 2 || files.length > 8) fail(`${d}: ${files.length} images (Google Play takes 2 to 8)`);
    out[type] = files;
  }
  for (const files of Object.values(out)) for (const f of files) if (statSync(f).size > 15 * 1024 * 1024) fail(`${f} is over 15 MB`);
  return out;
}

// Google sign-in (service account → access token) ----------------------------------------------------------------------
function loadKey() {
  let raw = null;
  if (opt('--key')) raw = readFileSync(home(opt('--key')), 'utf8');
  else if (process.env.PLAY_SERVICE_ACCOUNT_JSON) raw = process.env.PLAY_SERVICE_ACCOUNT_JSON;
  else if (process.env.PLAY_SERVICE_ACCOUNT_JSON_B64) raw = Buffer.from(process.env.PLAY_SERVICE_ACCOUNT_JSON_B64, 'base64').toString('utf8');
  if (!raw) fail('No key. Pass --key <service account .json file>.');
  let k;
  try { k = JSON.parse(raw); } catch { fail('The key is not valid JSON (use the .json file Google Cloud downloaded).'); }
  if (k.type !== 'service_account' || !k.client_email || !k.private_key) fail('The key is not a service account key.');
  return k;
}
const b64url = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
async function accessToken(key) {
  const now = Math.floor(Date.now() / 1000), aud = key.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud, iat: now, exp: now + 3600 }))}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(key.private_key);
  const r = await fetch(aud, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) fail(`Google sign-in failed (${r.status}): ${j.error_description || j.error || 'no token'}`);
  return j.access_token;
}

// API ------------------------------------------------------------------------------------------------------------------
let TOKEN = '';
async function api(method, path, { body, upload, contentType } = {}) {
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

// Main -----------------------------------------------------------------------------------------------------------------
const plan = ONLY.map(lang => ({ lang, text: TEXT ? readListing(lang) : null, images: IMAGES ? readImages(lang) : null }));
let problems = 0;
for (const p of plan) {
  if (!p.text) continue;
  for (const [k, max] of Object.entries(LIMITS)) {
    const n = chars(p.text[k]);
    if (n > max || n === 0) { console.error(`✖ ${p.lang} ${k}: ${n} characters (limit ${max})`); problems++; }
  }
}
if (problems) fail('Fix the listing text first.');
console.log(`Package ${PACKAGE} · ${plan.length} language(s) · text: ${TEXT ? 'yes' : 'no'} · images: ${IMAGES ? IMAGE_DIR : 'no'}`);
for (const p of plan) {
  const t = p.text, im = p.images;
  console.log(`  ${p.lang.padEnd(2)} ${t ? `${t.locale.padEnd(5)} title ${chars(t.title)}/30 · short ${chars(t.shortDescription)}/80 · full ${chars(t.fullDescription)}/4000` : ''}` +
    `${im ? ` · images ${Object.entries(im).map(([k, v]) => `${k.replace('Screenshots', '')} ${v.length}`).join(', ')}` : ''}`);
}
if (CHECK) { console.log('\n✔ Check passed (nothing was sent).'); process.exit(0); }

TOKEN = await accessToken(loadKey());
const edit = await api('POST', '/edits', { body: {} });
const E = `/edits/${edit.id}`;
console.log(`\nOpened edit ${edit.id}${APPLY ? '' : ' (dry run: it will be discarded)'}`);
try {
  const live = Object.fromEntries(((await api('GET', `${E}/listings`)).listings || []).map(l => [l.language, l]));
  for (const p of plan) {
    const t = p.text, locale = t?.locale || readListing(p.lang).locale, cur = live[locale];
    console.log(`\n— ${p.lang} (${locale})${cur ? '' : ' · not live yet: will be added'}`);
    if (t) {
      const title = p.lang === 'en' && !EN_TITLE && cur?.title ? cur.title : t.title;
      const next = { language: locale, title, shortDescription: t.shortDescription, fullDescription: t.fullDescription };
      for (const k of ['title', 'shortDescription', 'fullDescription']) {
        const was = cur?.[k] ?? '';
        if (was === next[k]) console.log(`  ${k}: unchanged`);
        else if (k === 'fullDescription') console.log(`  ${k}: changes (${chars(was)} → ${chars(next[k])} characters)`);
        else console.log(`  ${k}: "${was}" → "${next[k]}"`);
      }
      if (p.lang === 'en' && !EN_TITLE && cur?.title && cur.title !== t.title) console.log(`  (English app name kept; listing.md has "${t.title}". Use --en-title-from-file to change it.)`);
      if (APPLY) await api('PUT', `${E}/listings/${locale}`, { body: { ...next, video: cur?.video } });
    }
    if (p.images) {
      for (const [type, files] of Object.entries(p.images)) {
        const now = cur ? ((await api('GET', `${E}/listings/${locale}/${type}`)).images || []).length : 0;
        console.log(`  ${type}: ${now} live → replace with ${files.length}`);
        if (!APPLY) continue;
        if (now) await api('DELETE', `${E}/listings/${locale}/${type}`);
        for (const f of files) {
          const ct = /\.png$/i.test(f) ? 'image/png' : 'image/jpeg';
          await api('POST', `${E}/listings/${locale}/${type}`, { upload: true, body: readFileSync(f), contentType: ct });
          process.stdout.write('.');
        }
        process.stdout.write('\n');
      }
    }
  }
  if (!APPLY) {
    await api('DELETE', E);
    console.log('\n✔ Dry run finished. Nothing was changed. Run again with --apply to make these changes.');
  } else {
    const done = await api('POST', `${E}:commit`);
    console.log(`\n✔ Committed edit ${done.id}. Google Play now reviews the listing changes as usual.`);
  }
} catch (e) {
  await api('DELETE', E).catch(() => {});
  fail(`${e.message}\nThe edit was discarded; nothing was changed on Google Play.` +
    (e.status === 401 || e.status === 403 ? '\nCheck that the service account is invited in Play Console (Users and permissions) with the store presence permission for sisma; new access can take up to a day.' : ''));
}
