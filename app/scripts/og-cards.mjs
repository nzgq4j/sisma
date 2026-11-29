// Builds the 1200 × 630 social cards in public/og/ from a running local copy of the app, using the card texts in
// src/lib/seo.ts and live captures of each topic (feed list, map, globe in depth view, science visuals; In Depth
// articles use the science illustration closest to their subject, LIBRARY_VISUAL).
//
//   OG_CARDS=1 npm run build && OG_CARDS=1 npx next start -p 3100     (in another terminal)
//   node scripts/og-cards.mjs [http://localhost:3100] [card …]
//   node scripts/og-cards.mjs [http://localhost:3100] --locale=es,ja|all [library-<id> …]
//     In Depth cards in other languages (public/og/<locale>/library-<id>.jpg, for the In Depth posts on Bluesky,
//     lib/library-posts.ts): translated title, standfirst and label, and the illustration in that language.
//
// Needs Playwright with Chromium (npx playwright install chromium). The home card (home.jpg) is kept as it is
// unless "home" is named. Earthquake data is whatever the local server is serving.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { geoArea, geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';

// Playwright is not a project dependency: require() also finds a global install (NODE_PATH=$(npm root -g)).
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:3100';
const LOCALE_ARG = process.argv.find(a => a.startsWith('--locale='))?.slice(9);
const ONLY = process.argv.slice(2).filter(a => !a.startsWith('http') && !a.startsWith('--'));
const OUT = fileURLToPath(new URL('../public/og/', import.meta.url));
const BG = '#100c1d';

const browser = await chromium.launch();
const cards = await (await fetch(BASE + '/api/og-cards')).json();

/** A dark phone-sized page of the app, past onboarding and the splash. */
async function appPage(path, { width = 412, height = 760, scale = 2, lang = 'en' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: true, hasTouch: true, colorScheme: 'dark', locale: 'en-US' });
  await ctx.addInitScript(l => { localStorage.setItem('sisma.onboarded', '9'); sessionStorage.setItem('sisma.splash', '1'); localStorage.setItem('sisma.locale', l); }, lang);
  await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
  const page = await ctx.newPage();
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  return page;
}
const png = buf => 'data:image/png;base64,' + buf.toString('base64');

/** Picture for each card: { src, bleed } where bleed = transparent image drawn without a frame. */
const visuals = {
  async feed() {
    const p = await appPage('/app');
    await p.getByText('Strongest', { exact: true }).first().click(); await p.waitForTimeout(800);
    const seg = await p.getByText('Strongest', { exact: true }).first().boundingBox();
    const src = png(await p.screenshot({ clip: { x: 0, y: seg.y + seg.height + 14, width: 412, height: 450 } }));
    await p.context().close(); return { src };
  },
  async map() {
    const p = await appPage('/app/map', { width: 640, height: 640 });
    await p.addStyleTag({ content: '[data-filter-panel]{display:none!important} button{visibility:hidden!important}' });
    const src = png(await p.screenshot({ clip: { x: 0, y: 64, width: 640, height: 520 } }));
    await p.context().close(); return { src };
  },
  async globe() {
    const p = await appPage('/app/globe', { width: 560, height: 760 });
    const handle = p.locator('[data-filter-panel] button').first();
    await handle.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
    await p.getByRole('switch', { name: /Depth/ }).click(); await p.waitForTimeout(1200);
    await p.addStyleTag({ content: 'html,body,*{background:transparent!important} body *:not(canvas){visibility:hidden!important} canvas{visibility:visible!important}' });
    await p.waitForTimeout(300);
    const src = png(await p.locator('canvas').first().screenshot({ omitBackground: true }));
    await p.context().close(); return { src, bleed: true };
  },
  async science() {
    const parts = [];
    for (const id of ['plates', 'faults', 'waves', 'tsunami']) parts.push((await articleVisual(id)).src);
    return { grid: parts };
  },
  // In Depth (the long-form library): four of the illustrations its articles build on.
  async library() {
    const parts = [];
    for (const id of ['plates', 'faults', 'waves', 'depth']) parts.push((await articleVisual(id)).src);
    return { grid: parts };
  },
};
/** In Depth articles (library-<id> cards) take the science illustration closest to their subject. */
const LIBRARY_VISUAL = {
  'earthquake-prediction': 'mag', 'plate-tectonics-subduction': 'plates', 'faults-and-stress': 'faults',
  'earth-interior-seismic-waves': 'waves', 'aftershocks-and-hazards': 'depth',
  // "article:Tab" picks a tab of the illustration first (English tab label).
  'surface-waves-and-damage': 'waves:Surface', 'magnitude-scales': 'mag',
  'deep-focus-earthquakes': 'plates', 'volcano-seismology': 'ring',
};
/** In Depth articles with a picture of their own instead of a science illustration. */
const LIBRARY_CUSTOM = { 'italian-earthquakes': italyMap, 'phuket-tsunami-2004': phuketMap, 'earthquake-lights': lightsTimeline, 'los-angeles-basin-earthquakes': laBasinMap };

/**
 * Outline of Italy (world-atlas 50m) with the M6+ earthquakes of the Apennines since 1279 from the INGV CPTI15 v4.0
 * catalogue (scripts/data/italy-apennines-cpti15.json), sized by magnitude, in the app's dark map colours.
 */
function italyMap(lang = 'en') {
  const world = req('world-atlas/countries-50m.json');
  const { events } = req('./data/italy-apennines-cpti15.json');
  const words = social(lang).card;
  const countries = feature(world, world.objects.countries).features;
  const italy = countries.find(f => f.id === '380');
  const W = 500, H = 560;
  const proj = geoMercator().fitExtent([[6, 70], [W - 70, H - 58]], italy);
  const path = geoPath(proj);
  const others = countries.filter(f => f !== italy).map(f => path(f)).filter(Boolean).join('');
  const r = m => 5 + (m - 6) * 9;
  const color = m => (m >= 7 ? '#B5179E' : '#EE4266');
  const dots = [...events].sort((a, b) => b.mw - a.mw).map(e => {
    const [x, y] = proj([e.lon, e.lat]);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r(e.mw).toFixed(1)}" fill="${color(e.mw)}" fill-opacity="0.82" stroke="#0C1E36" stroke-width="1.5"/>`;
  }).join('');
  // A few of the events the article discusses, labelled on the Adriatic side with a short leader line.
  // Right-aligned to the panel edge on the Adriatic side, name over magnitude, with a leader line to the dot.
  const LABELS = [['2016-10-30', 'Norcia 2016', 150], ['2009-04-06', "L'Aquila 2009", 218], ['1915-01-13', 'Marsica 1915', 286], ['1980-11-23', 'Irpinia 1980', 380]];
  const labels = LABELS.map(([date, text, ty]) => {
    const e = events.find(v => v.date === date); const [x, y] = proj([e.lon, e.lat]);
    const tx = W - 16, left = tx - text.length * 10.2;
    return `<path d="M${(x + r(e.mw) * 0.75).toFixed(1)} ${(y - r(e.mw) * 0.4).toFixed(1)}L${(left - 8).toFixed(1)} ${(ty - 6).toFixed(1)}" stroke="#E4DFF5" stroke-opacity="0.75" stroke-width="1.5" fill="none"/>
<text x="${tx}" y="${ty}" text-anchor="end" font-size="19" font-weight="700" fill="#F2EFFB" stroke="#0C1E36" stroke-width="4" paint-order="stroke">${text}</text>
<text x="${tx}" y="${ty + 21}" text-anchor="end" font-size="16" font-weight="600" fill="#A9A2C6" stroke="#0C1E36" stroke-width="4" paint-order="stroke">Mw ${e.mw.toFixed(1)}</text>`;
  }).join('');
  const legend = (y, x, m, t) => `<circle cx="${x}" cy="${y - 6}" r="${r(m)}" fill="${color(m)}" fill-opacity="0.82"/><text x="${x + 18}" y="${y}" font-size="17" font-weight="600" fill="#E4DFF5">${t}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">
<rect width="${W}" height="${H}" fill="#0C1E36"/>
<path d="${others}" fill="#173A2A" fill-opacity="0.55" stroke="#2C5443" stroke-width="1"/>
<path d="${path(italy)}" fill="#1E4A35" stroke="#8FD1B0" stroke-width="2.5" stroke-linejoin="round"/>
${dots}${labels}
<rect width="${W}" height="62" fill="#191431" fill-opacity="0.92"/>
<text x="24" y="38" font-size="19" font-weight="700" fill="#CFC8F2">${words.italy_title.replace('{n}', events.length).replace('{year}', Math.min(...events.map(e => e.year)))}</text>
<rect y="${H - 52}" width="${W}" height="52" fill="#191431" fill-opacity="0.92"/>
${legend(H - 20, 30, 6.5, 'M6–6.9')}${legend(H - 20, 150, 7.1, 'M7+')}
<text x="${W - 24}" y="${H - 20}" text-anchor="end" font-size="15" fill="#A9A2C6">${words.italy_source}</text></svg>`;
  return { svg };
}

/**
 * Thailand outline (world-atlas 50m) with Phuket and Phang Nga provinces (OpenStreetMap, land only) highlighted, the
 * USGS epicentre of the 26 December 2004 earthquake off Sumatra, a dashed line to Phuket with the tsunami's travel
 * time (about 100 minutes, per the article), and Phuket, Khao Lak, Banda Aceh and Bangkok (scripts/data/phuket-2004.json).
 */
function phuketMap(lang = 'en') {
  const world = req('world-atlas/countries-50m.json');
  const data = req('./data/phuket-2004.json');
  const words = social(lang).card;
  const countries = feature(world, world.objects.countries).features;
  const thai = countries.find(f => f.id === '764');
  // d3-geo wants clockwise outer rings; GeoJSON from OpenStreetMap is counter-clockwise.
  const provinces = data.provinces.features.map(f => geoArea(f) > 2 * Math.PI ? { ...f, geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map(r => [...r].reverse()) } } : f);
  const W = 500, H = 560, { epicentre: ep, places } = data;
  const frame = { type: 'MultiPoint', coordinates: [[93.6, ep.lat - 2.6], [105.7, 20.5], [93.6, 20.5], [105.7, ep.lat - 2.6]] };
  const proj = geoMercator().fitExtent([[10, 66], [W - 10, H - 56]], frame);
  const path = geoPath(proj);
  const others = countries.filter(f => f !== thai).map(f => path(f)).filter(Boolean).join('');
  const [ex, ey] = proj([ep.lon, ep.lat]), [px, py] = proj([places.phuket.lon, places.phuket.lat]);
  const halo = 'stroke="#0C1E36" stroke-width="4" paint-order="stroke"';
  const place = (p, name, dx, dy, anchor = 'start', size = 17) => {
    const [x, y] = proj([p.lon, p.lat]);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="#F2EFFB" stroke="#0C1E36" stroke-width="1.5"/>
<text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" font-size="${size}" font-weight="700" fill="#F2EFFB" ${halo}>${name}</text>`;
  };
  const n = words.phuket_names;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">
<defs><clipPath id="thai"><path d="${path(thai)}"/></clipPath></defs>
<rect width="${W}" height="${H}" fill="#0C1E36"/>
<path d="${others}" fill="#173A2A" fill-opacity="0.55" stroke="#2C5443" stroke-width="1"/>
<path d="${path(thai)}" fill="#1E4A35" stroke="#8FD1B0" stroke-width="2.5" stroke-linejoin="round"/>
<g clip-path="url(#thai)">${provinces.map(f => `<path d="${path(f)}" fill="#FF7A59" fill-opacity="0.95"/>`).join('')}</g>
${(() => { const [[x0, y0], [x1, y1]] = path.bounds({ type: 'FeatureCollection', features: provinces }); const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.max(x1 - x0, y1 - y0) / 2 + 9;
  return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="#FF7A59" fill-opacity="0.12" stroke="#FF7A59" stroke-width="2.5"/>`; })()}
<path d="M${ex.toFixed(1)} ${ey.toFixed(1)}Q${((ex + px) / 2 - 30).toFixed(1)} ${((ey + py) / 2 - 10).toFixed(1)} ${(px - 6).toFixed(1)} ${(py + 4).toFixed(1)}" fill="none" stroke="#7FD3FF" stroke-width="2.5" stroke-dasharray="7 6"/>
<text x="${((ex + px) / 2 + 2).toFixed(1)}" y="${((ey + py) / 2 + 22).toFixed(1)}" font-size="16" font-weight="700" fill="#7FD3FF" ${halo}>${words.phuket_wave}</text>
${place(places.bangkok, n.bangkok, 9, 6)}${place(places.bandaaceh, n.bandaaceh, -10, 5, 'end', 15)}
${place(places.khaolak, n.khaolak, -10, 0, 'end')}${place(places.phuket, n.phuket, 10, 14)}
<g transform="translate(${ex.toFixed(1)},${ey.toFixed(1)})"><circle r="26" fill="none" stroke="#B5179E" stroke-opacity="0.45" stroke-width="6"/><circle r="10" fill="#B5179E" stroke="#0C1E36" stroke-width="2"/><circle r="17" fill="none" stroke="#F2EFFB" stroke-width="3"/></g>
<text x="${(ex + 32).toFixed(1)}" y="${(ey - 4).toFixed(1)}" font-size="18" font-weight="800" fill="#F2EFFB" ${halo}>${words.phuket_epicentre}</text>
<text x="${(ex + 32).toFixed(1)}" y="${(ey + 17).toFixed(1)}" font-size="15" font-weight="600" fill="#A9A2C6" ${halo}>Mw ${ep.mag.toFixed(1)} · ${ep.depthKm} km</text>
<rect width="${W}" height="62" fill="#191431" fill-opacity="0.92"/>
<text x="24" y="38" font-size="19" font-weight="700" fill="#CFC8F2">${words.phuket_title}</text>
<rect y="${H - 52}" width="${W}" height="52" fill="#191431" fill-opacity="0.92"/>
<circle cx="35" cy="${H - 26}" r="9" fill="#FF7A59" fill-opacity="0.35" stroke="#FF7A59" stroke-width="2.5"/><text x="54" y="${H - 20}" font-size="16" font-weight="600" fill="#E4DFF5">${words.phuket_area}</text>
<text x="${W - 24}" y="${H - 20}" text-anchor="end" font-size="14" fill="#A9A2C6">${words.phuket_source}</text></svg>`;
  return { svg };
}

/**
 * Earthquake lights: a timeline of the reported cases the article discusses (Helice 373 BCE to L'Aquila 2009), each a
 * point of light with its date, place and a short note (content/library-social/<locale>.json, card.lights_*).
 */
function lightsTimeline(lang = 'en') {
  const words = social(lang).card;
  const ev = words.lights_events;
  const order = ['helice', 'sanfrancisco', 'matsushiro', 'saguenay', 'pisco', 'laquila'];
  const W = 500, H = 560, top = 62, bottom = 52, x0 = 44, tx = 74;
  const step = (H - top - bottom) / order.length;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  // Rough text width (CJK about 1 em, Latin about 0.56 em) to shrink a line that would not fit.
  const em = t => [...t].reduce((n, c) => n + (/[　-鿿＀-￯]/.test(c) ? 1 : 0.56), 0);
  const fit = (t, size, max) => Math.min(size, Math.floor(max / Math.max(1, em(t))));
  const halo = 'stroke="#0B1026" stroke-width="4" paint-order="stroke"';
  const rows = order.map((k, i) => {
    const e = ev[k], cy = top + step * (i + 0.5);
    const head = `${e.when} · ${e.place}`, max = W - tx - 18;
    return `<circle cx="${x0}" cy="${cy.toFixed(1)}" r="26" fill="url(#glow)"/>
<circle cx="${x0}" cy="${cy.toFixed(1)}" r="6.5" fill="#F4FBFF"/>
<text x="${tx}" y="${(cy - 4).toFixed(1)}" font-size="${fit(head, 21, max)}" font-weight="800" fill="#F2EFFB" ${halo}>${esc(head)}</text>
<text x="${tx}" y="${(cy + 20).toFixed(1)}" font-size="${fit(e.note, 17, max)}" font-weight="600" fill="#A9C8E8" ${halo}>${esc(e.note)}</text>`;
  }).join('');
  const y1 = top + step * 0.5, y2 = top + step * (order.length - 0.5);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">
<defs>
<radialGradient id="glow"><stop offset="0" stop-color="#DFF3FF" stop-opacity="0.95"/><stop offset="0.35" stop-color="#7FD3FF" stop-opacity="0.55"/><stop offset="1" stop-color="#7FD3FF" stop-opacity="0"/></radialGradient>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1026"/><stop offset="1" stop-color="#17143A"/></linearGradient>
<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7FD3FF" stop-opacity="0.15"/><stop offset="0.5" stop-color="#7FD3FF" stop-opacity="0.6"/><stop offset="1" stop-color="#7FD3FF" stop-opacity="0.15"/></linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<rect x="${x0 - 1.5}" y="${y1.toFixed(1)}" width="3" height="${(y2 - y1).toFixed(1)}" fill="url(#beam)"/>
${rows}
<rect width="${W}" height="${top}" fill="#191431" fill-opacity="0.92"/>
<text x="24" y="38" font-size="${fit(words.lights_title, 19, W - 48)}" font-weight="700" fill="#CFC8F2">${esc(words.lights_title)}</text>
<rect y="${H - bottom}" width="${W}" height="${bottom}" fill="#191431" fill-opacity="0.92"/>
<text x="${W - 24}" y="${H - 20}" text-anchor="end" font-size="15" fill="#A9A2C6">${esc(words.lights_source)}</text></svg>`;
  return { svg };
}

/**
 * Los Angeles Basin: the coast of Southern California (world-atlas 50m) with Los Angeles County (OpenStreetMap,
 * clipped to land) and the epicentres of the four earthquakes the article discusses (USGS ComCat), each labelled with
 * its year, name and the magnitude the article gives (scripts/data/la-basin.json).
 */
function laBasinMap(lang = 'en') {
  const world = req('world-atlas/countries-50m.json');
  const data = req('./data/la-basin.json');
  const words = social(lang).card;
  const countries = feature(world, world.objects.countries).features;
  const usa = countries.find(f => f.id === '840');
  // d3-geo wants clockwise outer rings; GeoJSON from OpenStreetMap is counter-clockwise.
  const county = geoArea(data.county) > 2 * Math.PI ? { ...data.county, geometry: { ...data.county.geometry, coordinates: data.county.geometry.coordinates.map(p => p.map(r => [...r].reverse())) } } : data.county;
  const W = 500, H = 560;
  const frame = { type: 'MultiPoint', coordinates: [[-119.35, 33.0], [-117.25, 34.95], [-119.35, 34.95], [-117.25, 33.0]] };
  const proj = geoMercator().fitExtent([[10, 66], [W - 10, H - 56]], frame);
  const path = geoPath(proj);
  const others = countries.filter(f => f !== usa).map(f => path(f)).filter(Boolean).join('');
  const halo = 'stroke="#0C1E36" stroke-width="4" paint-order="stroke"';
  const n = words.la_names;
  // Label size: 18 px, smaller where the text would run past the panel edge (CJK about 1 em, Latin about 0.58 em, bold).
  const fitLabel = (t, room) => Math.min(18, Math.floor(room / [...t].reduce((k, c) => k + (/[\u3000-\u9fff\uff00-\uffef]/.test(c) ? 1 : 0.58), 0)));
  // Label side for each epicentre: [dx, dy, anchor] from the dot.
  const at = { northridge: [-16, -4, 'end'], sanfernando: [16, -12, 'start'], whittier: [-4, 36, 'start'], longbeach: [18, 10, 'start'] };
  const quakes = data.quakes.map(q => {
    const [x, y] = proj([q.lon, q.lat]), [dx, dy, anchor] = at[q.key];
    return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="17" fill="none" stroke="#B5179E" stroke-opacity="0.45" stroke-width="5"/><circle r="8" fill="#B5179E" stroke="#0C1E36" stroke-width="2"/><circle r="12.5" fill="none" stroke="#F2EFFB" stroke-width="2.5"/></g>
<text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" font-size="${fitLabel(`${q.year} ${n[q.key]}`, anchor === 'end' ? x + dx - 8 : W - 8 - (x + dx))}" font-weight="800" fill="#F2EFFB" ${halo}>${q.year} ${n[q.key]}</text>
<text x="${(x + dx).toFixed(1)}" y="${(y + dy + 20).toFixed(1)}" text-anchor="${anchor}" font-size="15" font-weight="600" fill="#A9A2C6" ${halo}>${q.mag}</text>`;
  }).join('');
  const [lx, ly] = proj([data.places.losangeles.lon, data.places.losangeles.lat]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">
<defs><clipPath id="land"><path d="${path(usa)}"/></clipPath></defs>
<rect width="${W}" height="${H}" fill="#0C1E36"/>
<path d="${others}" fill="#173A2A" fill-opacity="0.55" stroke="#2C5443" stroke-width="1"/>
<path d="${path(usa)}" fill="#1E4A35" stroke="#8FD1B0" stroke-width="2.5" stroke-linejoin="round"/>
<g clip-path="url(#land)"><path d="${path(county)}" fill="#FF7A59" fill-opacity="0.28" stroke="#FF7A59" stroke-width="2.5" stroke-linejoin="round"/></g>
<rect x="${(lx - 5).toFixed(1)}" y="${(ly - 5).toFixed(1)}" width="10" height="10" fill="#F2EFFB" stroke="#0C1E36" stroke-width="1.5"/>
<text x="${(lx - 10).toFixed(1)}" y="${(ly + 22).toFixed(1)}" text-anchor="end" font-size="16" font-weight="700" fill="#F2EFFB" ${halo}>${n.losangeles}</text>
${quakes}
<rect width="${W}" height="62" fill="#191431" fill-opacity="0.92"/>
<text x="24" y="38" font-size="19" font-weight="700" fill="#CFC8F2">${words.la_title}</text>
<rect y="${H - 52}" width="${W}" height="52" fill="#191431" fill-opacity="0.92"/>
<rect x="26" y="${H - 35}" width="18" height="18" rx="3" fill="#FF7A59" fill-opacity="0.35" stroke="#FF7A59" stroke-width="2.5"/><text x="54" y="${H - 20}" font-size="16" font-weight="600" fill="#E4DFF5">${words.la_county}</text>
<text x="${W - 24}" y="${H - 20}" text-anchor="end" font-size="14" fill="#A9A2C6">${words.la_source}</text></svg>`;
  return { svg };
}

/** The article's illustration (canvas or widget): the block after the intro. */
async function articleVisual(spec, lang = 'en') {
  const [id, tab] = spec.split(':');
  const p = await appPage('/app/science/' + id, { width: 412, height: 900, lang });
  if (tab) {
    // The tab's English label gives its position, so the same tab is chosen in every language.
    const tabs = p.locator('article button');
    let at = tabIndex.get(spec);
    if (at === undefined) {
      const e = await appPage('/app/science/' + id, { width: 412, height: 900 });
      at = (await e.locator('article button').allInnerTexts()).findIndex(t => t.trim() === tab);
      await e.context().close(); tabIndex.set(spec, at);
    }
    await tabs.nth(at).click();
  }
  await p.waitForTimeout(1500);
  const src = png(await p.locator('article > *').nth(3).screenshot());
  await p.context().close(); return { src };
}
const tabIndex = new Map();
const req = createRequire(import.meta.url);
/** Per-language wording for the In Depth cards and posts (content/library-social/<locale>.json). */
const social = l => req(`../src/content/library-social/${l}.json`);

/** Lays out one card: logo, kicker, heading, sub line and URL on the left; the picture on the right. */
async function render(key, card, vis, { lang = 'en', out = OUT + key + '.jpg' } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 } })).newPage();
  await page.goto(BASE + '/terms');
  const faces = await page.evaluate(() => [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } })
    .filter(r => r instanceof CSSFontFaceRule && /Figtree/.test(r.style.fontFamily)).map(r => r.cssText).join('\n'));
  const icon = await (await fetch(BASE + '/icon.svg')).text();
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const frame = 'border-radius:28px;border:1px solid rgba(255,255,255,.10);box-shadow:0 30px 80px rgba(0,0,0,.45)';
  const picture = vis.bleed
    ? `<img src="${vis.src}" style="position:absolute;right:-120px;top:50%;transform:translateY(-50%);height:700px">`
    : vis.grid
      ? `<div style="position:absolute;right:56px;top:50%;transform:translateY(-50%);display:grid;grid-template-columns:250px 250px;gap:14px">${vis.grid.map(s => `<div style="width:250px;height:230px;overflow:hidden;${frame};background:#191431"><img src="${s}" style="width:100%;height:100%;object-fit:cover"></div>`).join('')}</div>`
      : vis.svg
        ? `<div style="position:absolute;right:56px;top:50%;transform:translateY(-50%);width:500px;overflow:hidden;${frame};background:#191431">${vis.svg}</div>`
        : `<div style="position:absolute;right:56px;top:50%;transform:translateY(-50%);width:500px;max-height:500px;overflow:hidden;${frame};background:#191431"><img src="${vis.src}" style="width:100%;display:block"></div>`;
  const url = 'sisma.io' + (card.path === '/' ? '' : card.path);
  // Long titles (In Depth articles) get a smaller heading and a shorter sub line, so nothing runs into the logo or the
  // address; a long address gets a smaller size so it stays on one line.
  // Visual length: CJK characters are about twice as wide as Latin ones.
  const hl = [...card.heading].reduce((n, c) => n + (/[\u3000-\u9fff\uff00-\uffef]/.test(c) ? 2 : 1), 0), headSize = hl <= 30 ? 58 : hl <= 48 ? 50 : 42;
  const sub = hl > 48 ? card.sub.replace(/^(.{0,90}\S*).*$/s, (m, a) => (a.length < card.sub.length ? a.replace(/[\s,;:.–—-]+$/, '') + '…' : a)) : card.sub;
  const urlSize = url.length > 44 ? 17 : 22;
  await page.setContent(`<html><head><style>${faces} html,body{margin:0;font-family:Figtree,${CJK[lang] ? `'${CJK[lang]}',` : ''}sans-serif}</style></head><body>
    <div style="position:fixed;inset:0;background:radial-gradient(circle at 900px 315px,#2e2275 0,${BG} 520px);overflow:hidden">
      ${picture}
      <div style="position:absolute;left:68px;top:64px;bottom:60px;width:${vis.bleed ? 600 : 540}px;display:flex;flex-direction:column">
        <div style="display:flex;align-items:center;gap:14px"><div style="width:52px;height:52px">${icon}</div><div style="font-size:40px;font-weight:800;color:#fff">sisma</div></div>
        <div style="margin-top:auto;font-size:22px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#a996ff">${esc(card.kicker)}</div>
        <div style="margin-top:12px;font-size:${headSize}px;font-weight:800;color:#fff;line-height:1.05;letter-spacing:-1px">${esc(card.heading)}</div>
        <div style="margin-top:20px;font-size:${hl > 48 ? 23 : 26}px;color:#cfc8f2;line-height:1.35;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${hl > 48 ? 2 : 3};overflow:hidden">${esc(sub)}</div>
        <div style="margin-top:auto;padding-top:24px;font-size:${urlSize}px;font-weight:700;color:#a996ff;white-space:nowrap">${esc(url)}</div>
      </div>
    </div></body></html>`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(out, await page.screenshot({ type: 'jpeg', quality: 88 }));
  await page.context().close();
  console.log(out.slice(OUT.length - 3));
}
const CJK = { ja: 'Noto Sans CJK JP', zh: 'Noto Sans CJK SC' };

if (LOCALE_ARG) {
  // In Depth cards in other languages: public/og/<locale>/library-<id>.jpg.
  const langs = LOCALE_ARG === 'all' ? ['es', 'fr', 'de', 'it', 'pt', 'ja', 'zh', 'id', 'tr'] : LOCALE_ARG.split(',');
  const library = req('../src/content/library.json');
  for (const lang of langs) {
    const text = req(`../src/content/library/${lang}.json`), label = req(`../src/i18n/messages/${lang}.json`).library.title;
    mkdirSync(`${OUT}${lang}`, { recursive: true });
    for (const a of library) {
      const key = `library-${a.id}`;
      if (ONLY.length && !ONLY.includes(key)) continue;
      const t = text[a.id] ?? a;
      const card = { ...cards[key], kicker: label, heading: t.title, sub: t.dek };
      const vis = LIBRARY_CUSTOM[a.id]?.(lang) ?? await articleVisual(LIBRARY_VISUAL[a.id] ?? 'plates', lang);
      await render(key, card, vis, { lang, out: `${OUT}${lang}/${key}.jpg` });
    }
  }
} else {
  for (const [key, card] of Object.entries(cards)) {
    if (ONLY.length ? !ONLY.includes(key) : (key === 'home' || !card.heading)) continue;
    const vis = key.startsWith('science-') ? await articleVisual(key.slice(8))
      : key.startsWith('library-') ? (LIBRARY_CUSTOM[key.slice(8)]?.() ?? await articleVisual(LIBRARY_VISUAL[key.slice(8)] ?? 'plates'))
        : await visuals[key]?.();
    if (!vis) { console.warn('no picture for', key); continue; }
    await render(key, card, vis);
  }
}
await browser.close();
