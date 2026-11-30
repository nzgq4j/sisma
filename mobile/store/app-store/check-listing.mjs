// Checks listing.json against App Store Connect's limits, for every language.
//   node mobile/store/app-store/check-listing.mjs
import { readFileSync } from 'node:fs';

export const APP_STORE_LOCALES = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it', pt: 'pt-BR', ja: 'ja', zh: 'zh-Hans', id: 'id', tr: 'tr' };
const LIMITS = { name: 30, subtitle: 30, promotional_text: 170, description: 4000, keywords: 100, whats_new: 4000 };
const data = JSON.parse(readFileSync(new URL('./listing.json', import.meta.url), 'utf8'));
let bad = 0;
for (const loc of Object.keys(APP_STORE_LOCALES)) {
  const l = data[loc];
  if (!l) { console.log(`${loc}: missing`); bad++; continue; }
  const counts = Object.entries(LIMITS).map(([k, max]) => {
    const n = [...(l[k] ?? '')].length;
    if (!l[k] || n > max) bad++;
    return `${k} ${n}/${max}${!l[k] || n > max ? ' ✗' : ''}`;
  });
  if (/,\s/.test(l.keywords ?? '')) { bad++; counts.push('keywords: space after comma ✗'); }
  console.log(`${loc} (${APP_STORE_LOCALES[loc]}): ${counts.join(', ')}`);
}
process.exit(bad ? 1 : 0);
