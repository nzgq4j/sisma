// Server only: the newest In Depth articles for the front page (components/site/HomePage.tsx), with just the text the
// cards show, in every language. The full library (content/library.json and its translations) stays out of the
// front page's JavaScript.
import { LIBRARY, LIBRARY_PATH, libraryHref, loadLibraryTranslation, localLibrary } from './library';
import type { Locale } from '@/i18n/I18nProvider';
import locales from '@/i18n/locales.json';

export interface InDepthTeaser { id: string; href: string; icon: string; tone: string; mins: string; title: string; dek: string; lang: Locale }
export interface InDepthTeasers { href: string; count: number; items: Partial<Record<Locale, InDepthTeaser[]>> }

/** The `n` newest articles (articles published the same day: the later one in the library first). */
export async function inDepthTeasers(n = 6): Promise<InDepthTeasers> {
  const newest = LIBRARY.map((a, i) => ({ a, i }))
    .sort((x, y) => y.a.published.localeCompare(x.a.published) || y.i - x.i).slice(0, n).map(x => x.a);
  const items: InDepthTeasers['items'] = {};
  for (const { code } of locales as { code: Locale }[]) {
    const tr = await loadLibraryTranslation(code).catch(() => null);
    items[code] = newest.map(src => {
      const a = localLibrary(src, tr, code);
      return { id: a.id, href: libraryHref(a.id), icon: a.icon, tone: a.tone, mins: String(a.mins), title: a.title, dek: a.dek, lang: a.lang };
    });
  }
  return { href: LIBRARY_PATH, count: LIBRARY.length, items };
}
