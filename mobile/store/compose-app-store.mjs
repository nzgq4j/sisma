// App Store screenshots: frames iPhone and iPad screenshots (from the Simulator or a device) in a device-style frame
// over backdrop.webp with the two-line headline of store-text.json (white line, violet line), as compose-store.mjs does
// for Google Play. Input: out/app-store-screens/<locale>/{iphone,ipad}/<n>-<name>.png, where <name> is a store-text.json
// key (feed, detail, map, region, globe, depth, science, alerts). Output: out/app-store/<locale>/iphone-6.9/ at
// 1320 × 2868 and out/app-store/<locale>/ipad-13/ at 2064 × 2752, App Store Connect's 6.9" iPhone and 13" iPad sizes
// (JPEG, no transparency). Screenshots in portrait.
//
//   NODE_PATH=$(npm root -g) node mobile/store/compose-app-store.mjs [locale …]
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const require = createRequire(new URL('../../app/package.json', import.meta.url));
const { chromium } = require('playwright');
const sharp = require('sharp');

const TEXT = JSON.parse(readFileSync(`${dir}store-text.json`, 'utf8'));
const ONLY = process.argv.slice(2);
const ACCENT = '#8F74FF';
const CJK = { ja: "'Noto Sans CJK JP'", zh: "'Noto Sans CJK SC'" };
/** Canvas, screen width in the frame (height follows the screenshot), frame top, headline band, corner radius, bezel,
 *  the screenshots' pixel ratio (to size the Dynamic Island in points), and whether the device has one. */
const DEVICES = {
  iphone: { out: 'iphone-6.9', W: 1320, H: 2868, sw: 960, top: 610, band: 560, radius: 132, bezel: 30, dpr: 3, island: true },
  ipad: { out: 'ipad-13', W: 2064, H: 2752, sw: 1460, top: 540, band: 500, radius: 44, bezel: 46, dpr: 2, island: false },
};

const b64 = (file, type) => `data:${type};base64,${readFileSync(file).toString('base64')}`;
const backdrop = b64(`${dir}backdrop.webp`, 'image/webp');
const fonts = `
@font-face { font-family: Figtree; src: url(${b64(`${dir}fonts/Figtree-latin.woff2`, 'font/woff2')}) format('woff2'); font-weight: 300 900;
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
@font-face { font-family: Figtree; src: url(${b64(`${dir}fonts/Figtree-latin-ext.woff2`, 'font/woff2')}) format('woff2'); font-weight: 300 900;
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1E00-1EFF, U+2020, U+20A0-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }`;
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function page(d, l, shot, shotW, shotH, [a, b]) {
  const { W, H, sw, top, band, radius, bezel } = d;
  const sh = Math.round(sw * shotH / shotW), k = sw / (shotW / d.dpr); // points → px in the frame
  const rim = 6, fw = sw + 2 * (bezel + rim), fh = sh + 2 * (bezel + rim);
  const font = CJK[l] ? `${CJK[l]}, sans-serif` : 'Figtree, sans-serif';
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><style>${fonts}
* { margin: 0; box-sizing: border-box; }
body { width: ${W}px; height: ${H}px; overflow: hidden; position: relative; background: #05060a url(${backdrop}) center / cover no-repeat; font-family: ${font}; }
.shade { position: absolute; inset: 0 0 auto 0; height: ${band + 360}px; background: linear-gradient(rgba(3,4,10,.9) 0%, rgba(3,4,10,.74) 50%, rgba(3,4,10,0) 100%); }
.foot { position: absolute; inset: auto 0 0 0; height: 320px; background: linear-gradient(rgba(3,4,10,0), rgba(3,4,10,.6)); }
.head { position: absolute; top: 0; left: 70px; right: 70px; height: ${band}px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.head div { white-space: nowrap; font-weight: ${CJK[l] ? 700 : 900}; line-height: 1.02; letter-spacing: ${CJK[l] ? '0.02em' : '-0.01em'}; text-shadow: 0 6px 30px rgba(0,0,0,.6); }
.l1 { color: #fff; } .l2 { color: ${ACCENT}; }
.dev { position: absolute; left: ${(W - fw) / 2}px; top: ${top}px; width: ${fw}px; height: ${fh}px; padding: ${rim}px; border-radius: ${radius + bezel + rim}px;
       background: linear-gradient(140deg, #f2f4f8 0%, #9aa0ad 18%, #4b505c 42%, #2b2e36 58%, #7d8290 80%, #e6e9ef 100%);
       box-shadow: 0 0 0 1.5px rgba(255,255,255,.55), 0 50px 110px rgba(0,0,0,.7), 0 0 160px rgba(255,90,60,.22); }
.bezel { position: relative; width: 100%; height: 100%; padding: ${bezel}px; border-radius: ${radius + bezel}px; background: #030305; box-shadow: inset 0 0 0 2px rgba(255,255,255,.08); }
.bezel img { display: block; width: ${sw}px; height: ${sh}px; border-radius: ${radius}px; }
.island { position: absolute; top: ${bezel + Math.round(11 * k)}px; left: 50%; width: ${Math.round(125 * k)}px; height: ${Math.round(37 * k)}px; margin-left: ${-Math.round(62.5 * k)}px; border-radius: 999px; background: #000; }
.btn { position: absolute; width: 9px; border-radius: 4px; background: linear-gradient(90deg, #5d626e, #c8ccd5 50%, #5d626e); }
</style></head><body><div class="shade"></div><div class="foot"></div>
<div class="head"><div class="l1">${esc(a)}</div><div class="l2">${esc(b)}</div></div>
<div class="dev">${d.island ? `<div class="btn" style="right:-7px;top:${Math.round(fh * .26)}px;height:${Math.round(fh * .11)}px"></div>
<div class="btn" style="left:-7px;top:${Math.round(fh * .17)}px;height:${Math.round(fh * .035)}px"></div>
<div class="btn" style="left:-7px;top:${Math.round(fh * .23)}px;height:${Math.round(fh * .07)}px"></div><div class="btn" style="left:-7px;top:${Math.round(fh * .32)}px;height:${Math.round(fh * .07)}px"></div>`
    : `<div class="btn" style="right:-7px;top:${Math.round(fh * .06)}px;height:${Math.round(fh * .05)}px"></div><div class="btn" style="right:-7px;top:${Math.round(fh * .12)}px;height:${Math.round(fh * .05)}px"></div>`}
<div class="bezel"><img src="${shot}" alt="">${d.island ? '<div class="island"></div>' : ''}</div></div></body></html>`;
}

const browser = await chromium.launch();
for (const l of Object.keys(TEXT).filter(k => !k.startsWith('_') && (!ONLY.length || ONLY.includes(k)))) for (const [kind, D] of Object.entries(DEVICES)) {
  const src = `${dir}out/app-store-screens/${l}/${kind}`;
  if (!existsSync(src)) continue;
  const out = `${dir}out/app-store/${l}/${D.out}`;
  mkdirSync(out, { recursive: true });
  const tab = await browser.newPage({ viewport: { width: D.W, height: D.H }, deviceScaleFactor: 1 });
  for (const f of readdirSync(src).filter(f => /^\d+-\w+\.png$/.test(f)).sort()) {
    const name = f.replace(/^\d+-|\.png$/g, ''), lines = TEXT[l][name];
    if (!lines) { console.warn(`${l}/${f}: no headline "${name}" in store-text.json`); continue; }
    const meta = await sharp(`${src}/${f}`).metadata();
    if (meta.width > meta.height) { console.warn(`${l}/${kind}/${f}: landscape screenshot skipped (use portrait)`); continue; }
    await tab.setContent(page(D, l, b64(`${src}/${f}`, 'image/png'), meta.width, meta.height, lines), { waitUntil: 'load' });
    // Both lines the same size, as large as fits the band's width.
    await tab.evaluate(async ({ band }) => {
      await document.fonts.ready;
      const head = document.querySelector('.head'), lines = [...head.children];
      let size = 150;
      const fit = () => lines.every(d => d.getBoundingClientRect().width <= head.clientWidth) && lines.reduce((h, d) => h + d.getBoundingClientRect().height, 0) <= band * 0.62;
      lines.forEach(d => { d.style.fontSize = size + 'px'; });
      while (!fit() && size > 40) { size -= 2; lines.forEach(d => { d.style.fontSize = size + 'px'; }); }
    }, { band: D.band });
    const png = await tab.screenshot({ type: 'png' });
    await sharp(png).flatten({ background: '#05060a' }).jpeg({ quality: 92 }).toFile(`${out}/${f.replace('.png', '.jpg')}`);
    console.log(`${l}/${D.out}/${f.replace('.png', '.jpg')}`);
  }
  await tab.close();
}
await browser.close();
