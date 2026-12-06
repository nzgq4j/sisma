#!/usr/bin/env node
// Google Play app release: uploads the signed app bundle (.aab) and releases it on a track, with the release notes for
// every language, through the Google Play Developer API (Android Publisher v3, "edits"). No dependencies: Node 18+.
//
// Build the bundle first in Android Studio (Build → Generate Signed App Bundle, with the upload keystore). Then:
//
//   node mobile/store/play-release.mjs --key ~/Downloads/io-sisma-app-XXXX.json            dry run
//   node mobile/store/play-release.mjs --key ~/Downloads/io-sisma-app-XXXX.json --apply    release
//
// The dry run opens an edit, uploads the bundle into it (so Google Play checks the signature and the version code),
// shows the track's current release and the new one, then throws the edit away. Nothing is released until --apply.
//
// Options
//   --key <file>       Service account key (JSON), as for play-publish.mjs.
//   --aab <file>       The signed bundle. Default: mobile/android/app/release/app-release.aab (Android Studio's output).
//   --notes <file>     Release notes. Default: mobile/store/release-notes-<versionName>.txt (versionName from
//                      mobile/android/app/build.gradle). Format: <en-US> … </en-US> per language, each 500 characters
//                      at most.
//   --track <name>     production (default), beta (open testing), alpha (closed testing) or internal.
//   --rollout <0–1>    Staged rollout: the share of users who get it first, e.g. 0.2. Raise it later in Play Console.
//                      Without it the release goes to everyone on the track once Google approves it.
//   --apply            Release (commit the edit). Production releases go through Google's review as usual.
//   --check            Only check the bundle file and the notes on this computer; no network, no key needed.
//
// The service account needs, for sisma in Play Console (Users and permissions): "Release to production, exclude
// devices, and use Play App Signing" and "Release apps to testing tracks" (on top of the store presence permission).
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, args, chars, fail, home, loadKey, signIn, PACKAGE } from './play-api.mjs';

const STORE = dirname(fileURLToPath(import.meta.url));
const ANDROID = join(STORE, '..', 'android', 'app');
const { flag, opt } = args();
const APPLY = flag('--apply'), CHECK = flag('--check');
const TRACK = opt('--track') || 'production';
if (!['production', 'beta', 'alpha', 'internal'].includes(TRACK)) fail(`Unknown track "${TRACK}". Use production, beta, alpha or internal.`);
const ROLLOUT = opt('--rollout') !== undefined ? Number(opt('--rollout')) : null;
if (ROLLOUT !== null && !(ROLLOUT > 0 && ROLLOUT < 1)) fail('--rollout must be between 0 and 1, e.g. 0.2 for 20%.');

// The version in build.gradle (what Android Studio built).
const gradle = readFileSync(join(ANDROID, 'build.gradle'), 'utf8');
const versionCode = Number((gradle.match(/versionCode\s+(\d+)/) || [])[1]);
const versionName = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1];
if (!versionCode || !versionName) fail('Could not read versionCode / versionName from mobile/android/app/build.gradle.');

// The bundle.
const AAB = resolve(home(opt('--aab')) || join(ANDROID, 'release', 'app-release.aab'));
if (!existsSync(AAB)) fail(`No app bundle at ${AAB}\nBuild it in Android Studio: Build → Generate Signed App Bundle (release), or pass --aab <file>.`);
const aabInfo = statSync(AAB);
const bytes = readFileSync(AAB);
if (bytes.subarray(0, 2).toString('latin1') !== 'PK') fail(`${AAB} is not an app bundle (.aab).`);
const ageMin = Math.round((Date.now() - aabInfo.mtimeMs) / 60000);

// Release notes.
const NOTES = resolve(home(opt('--notes')) || join(STORE, `release-notes-${versionName}.txt`));
if (!existsSync(NOTES)) fail(`No release notes at ${NOTES}`);
const notes = [...readFileSync(NOTES, 'utf8').replace(/\r\n/g, '\n').matchAll(/<([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,4})?)>\n([\s\S]*?)\n<\/\1>/g)]
  .map(m => ({ language: m[1], text: m[2].trim() }));
if (!notes.length) fail(`${NOTES}: no <xx-YY> … </xx-YY> sections.`);
let bad = 0;
for (const n of notes) if (!n.text || chars(n.text) > 500) { console.error(`✖ ${n.language}: ${chars(n.text)} characters (limit 500)`); bad++; }
if (bad) fail('Fix the release notes first.');

console.log(`Package ${PACKAGE} · version ${versionName} (code ${versionCode}) · track ${TRACK}${ROLLOUT ? ` · staged rollout ${Math.round(ROLLOUT * 100)}%` : ''}`);
console.log(`  bundle  ${AAB} (${(aabInfo.size / 1048576).toFixed(1)} MB, built ${ageMin < 120 ? `${ageMin} min` : `${Math.round(ageMin / 60)} h`} ago)`);
console.log(`  notes   ${notes.map(n => `${n.language} ${chars(n.text)}`).join(' · ')}`);
if (ageMin > 24 * 60) console.log('  ⚠ The bundle is more than a day old: check it is the 1.4 build (rebuild if unsure).');
if (CHECK) { console.log('\n✔ Check passed (nothing was sent).'); process.exit(0); }

await signIn(loadKey(opt('--key')));
const edit = await api('POST', '/edits', { body: {} });
const E = `/edits/${edit.id}`;
console.log(`\nOpened edit ${edit.id}${APPLY ? '' : ' (dry run: it will be discarded)'}`);
try {
  const cur = await api('GET', `${E}/tracks/${TRACK}`).catch(e => (e.status === 404 ? { releases: [] } : Promise.reject(e)));
  for (const r of cur.releases || []) console.log(`  now on ${TRACK}: ${r.name || '(unnamed)'} · codes ${(r.versionCodes || []).join(', ')} · ${r.status}${r.userFraction ? ` ${Math.round(r.userFraction * 100)}%` : ''}`);
  if (!(cur.releases || []).length) console.log(`  now on ${TRACK}: nothing`);

  process.stdout.write(`  uploading the bundle (${(aabInfo.size / 1048576).toFixed(1)} MB)… `);
  const up = await api('POST', `${E}/bundles`, { upload: true, body: bytes, contentType: 'application/octet-stream' });
  console.log(`accepted: version code ${up.versionCode}`);
  if (up.versionCode !== versionCode) throw new Error(`The bundle's version code is ${up.versionCode}, but build.gradle says ${versionCode}. Rebuild the bundle after pulling, or fix build.gradle.`);

  const release = { name: `${versionName} (${versionCode})`, versionCodes: [String(up.versionCode)], releaseNotes: notes,
    status: ROLLOUT ? 'inProgress' : 'completed', ...(ROLLOUT ? { userFraction: ROLLOUT } : {}) };
  await api('PUT', `${E}/tracks/${TRACK}`, { body: { track: TRACK, releases: [release] } });
  console.log(`  new on ${TRACK}: ${release.name} · ${ROLLOUT ? `staged rollout to ${Math.round(ROLLOUT * 100)}%` : 'to everyone on the track'} · notes in ${notes.length} languages`);

  if (!APPLY) {
    await api('DELETE', E);
    console.log('\n✔ Dry run finished: Google Play accepted the bundle and the release. Nothing was released.\n  Run again with --apply to release it.');
  } else {
    const done = await api('POST', `${E}:commit`);
    console.log(`\n✔ Released in edit ${done.id}.${TRACK === 'production' ? ' Google reviews it as usual (Play Console → Publishing overview).' : ''}`);
  }
} catch (e) {
  await api('DELETE', E).catch(() => {});
  fail(`${e.message}\nThe edit was discarded; nothing was released.` +
    (e.status === 403 ? '\nThe service account needs the release permissions for sisma in Play Console (Users and permissions): "Release to production, exclude devices, and use Play App Signing" and "Release apps to testing tracks".' : ''));
}
