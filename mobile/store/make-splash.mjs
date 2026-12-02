// Draws the apps' launch screens: brand violet with the sisma mark, the wordmark and the tagline, the same
// composition as the web splash that follows (app/src/components/splash/Splash.tsx), so the hand-over is seamless.
//   NODE_PATH=$(npm root -g) node mobile/store/make-splash.mjs
// Writes:
// - Android: res/drawable*/splash.png (all densities, portrait and landscape: the launch window's background on older
//   versions) and res/drawable-*dpi/splash_branding.png (the wordmark and tagline Android 12+ shows at the bottom of its
//   system splash, 200 × 80 dp). The centred mark on Android 12+ is the vector drawable splash_icon.xml.
// - iOS: App/Assets.xcassets/Splash.imageset (2732 × 2732, shown aspect-filled by LaunchScreen.storyboard).
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../../app/package.json', import.meta.url))('playwright');
const HERE = dirname(fileURLToPath(import.meta.url));
const MOBILE = join(HERE, '..');
const RES = join(MOBILE, 'android/app/src/main/res');
const IOS_SET = join(MOBILE, 'ios/App/App/Assets.xcassets/Splash.imageset');
const VIOLET = '#6C4BF4';
const TAGLINE = 'The Pulse of a Living Planet'; // app/src/i18n/messages/en.json app_tag
const PATH = readFileSync(join(MOBILE, '../app/src/components/logo-path.ts'), 'utf8').match(/'(M[^']+)'/)[1];
const FONT = readFileSync(join(HERE, 'fonts/Figtree-latin.woff2')).toString('base64');

/**
 * One page: the composition at a given size. `u` is the size of one web-splash pixel (mark 88, wordmark 40, tagline
 * 15 on a phone), `mark` false leaves the mark out (Android 12+ branding image).
 */
const html = (w, h, u, { bg = VIOLET, mark = true } = {}) => `<!doctype html><html><head><style>
@font-face { font-family: Figtree; src: url(data:font/woff2;base64,${FONT}) format('woff2'); font-weight: 300 900; }
html, body { margin: 0; width: ${w}px; height: ${h}px; background: ${bg}; overflow: hidden; }
body { display: flex; align-items: center; justify-content: center; font-family: Figtree, sans-serif; color: #fff; }
.c { display: flex; flex-direction: column; align-items: center; gap: ${10 * u}px; }
svg { width: ${88 * u}px; height: ${88 * u}px; fill: #fff; }
.w { font-size: ${40 * u}px; font-weight: 800; letter-spacing: -.03em; line-height: 1; margin-top: ${mark ? 6 * u : 0}px; }
.t { font-size: ${15 * u}px; font-weight: 600; opacity: .8; white-space: nowrap; }
</style></head><body><div class="c">${mark ? `<svg viewBox="0 -960 960 960"><path d="${PATH}"/></svg>` : ''}<div class="w">sisma</div><div class="t">${TAGLINE}</div></div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function shot(file, w, h, u, opts) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html(w, h, u, opts));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file, omitBackground: opts?.bg === 'transparent' });
  console.log(file.replace(MOBILE + '/', ''), `${w}×${h}`);
}

// Android launch-window backgrounds: every existing splash.png, redrawn at its own size. Sized from the short side
// (a 360-dp-wide phone shows the same proportions as the web splash on a 390-pt phone).
for (const dir of readdirSync(RES).filter(d => d.startsWith('drawable'))) {
  const file = join(RES, dir, 'splash.png');
  if (!existsSync(file)) continue;
  const { w, h } = pngSize(file);
  await shot(file, w, h, Math.min(w, h) / 390);
}

// Android 12+ branding image: 200 × 80 dp, transparent, wordmark and tagline only.
for (const [dpi, s] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  mkdirSync(join(RES, `drawable-${dpi}`), { recursive: true });
  await shot(join(RES, `drawable-${dpi}`, 'splash_branding.png'), 200 * s, 80 * s, 0.78 * s, { bg: 'transparent', mark: false });
}

// iOS: 2732 px square = 1366 pt at 2 px/pt, aspect-filled. A 932-pt-tall phone shows it at 0.68 pt per pt, so 2.6 px
// per web pixel puts the mark at about 85 pt on screen and keeps the tagline inside the visible width.
for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) await shot(join(IOS_SET, f), 2732, 2732, 2.6);

await browser.close();

function pngSize(file) {
  const b = readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
