// Search and social metadata per topic: title, description, canonical URL and a 1200 × 630 card in public/og/
// (built by scripts/og-cards.mjs from the running app). English, like the science articles; the interface is translated.
import type { Metadata } from 'next';
import science from '@/content/science.json';
import { LIBRARY, LIBRARY_PATH, libraryArticle, libraryHref } from '@/lib/library';
import en from '@/i18n/messages/en.json';

export const SITE_URL = 'https://sisma.io';

export interface Card {
  /** <title> and og:title */
  title: string;
  /** meta description, ≤ 160 characters */
  description: string;
  /** page path, also the canonical URL */
  path: string;
  /** /og/<image>.jpg */
  image: string;
  alt: string;
  /** Text drawn on the card image */
  kicker: string;
  heading: string;
  sub: string;
}

/** Shortens text to whole words, ending with … when it was cut. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:—–-]+$/, '') + '…';
}

const firstSentence = (text: string) => text.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? text;

export const CARDS = {
  home: {
    title: 'sisma — Live Earthquake Map, Globe & Alerts',
    description: 'Track earthquakes worldwide in real time. Live data from USGS, EMSC, GeoNet and JMA on a map and 3D globe, with custom alerts, felt reports and the science behind them.',
    path: '/', image: 'home', alt: 'sisma: live earthquakes worldwide on a 3D globe, with real-time data from USGS, EMSC, GeoNet and JMA',
    kicker: '', heading: 'Live earthquakes, worldwide', sub: 'Real-time data from USGS, EMSC, GeoNet and JMA on a map and 3D globe, with custom alerts.',
  },
  feed: {
    title: 'Earthquakes Today: Live Feed of Recent Earthquakes | sisma',
    description: 'The latest earthquakes worldwide from USGS, EMSC, GeoNet and JMA. Sort by latest, nearest or strongest, with magnitude, depth and distance for each event.',
    path: '/app', image: 'feed', alt: 'A list of recent earthquakes sorted by strength, with magnitude, place, depth and distance',
    kicker: 'Live feed', heading: 'Earthquakes right now', sub: 'Latest, nearest or strongest, merged from four seismic agencies.',
  },
  map: {
    title: 'Live Earthquake Map | sisma',
    description: 'Interactive world map of recent earthquakes coloured by magnitude, with tectonic plate boundaries. Zoom from the whole planet down to street level.',
    path: '/app/map', image: 'map', alt: 'World map with recent earthquakes as pins coloured by magnitude',
    kicker: 'Map', heading: 'Live earthquake map', sub: 'Every recent earthquake, coloured by magnitude, with plate boundaries.',
  },
  globe: {
    title: '3D Earthquake Globe | sisma',
    description: 'Spin a 3D globe of recent earthquakes and switch to depth view to see how deep each one struck, from the surface down to 700 km.',
    path: '/app/globe', image: 'globe', alt: '3D globe with recent earthquakes coloured by depth',
    kicker: '3D globe', heading: 'See how deep they strike', sub: 'Spin the globe, or switch to depth view to see each earthquake by depth.',
  },
  science: {
    title: 'How Earthquakes Work: Illustrated Science | sisma',
    description: 'Eight illustrated guides to plate tectonics, faults, seismic waves, magnitude, depth, tsunamis, the Pacific Ring of Fire and earthquake preparedness.',
    path: '/app/science', image: 'science', alt: 'Diagrams of plate tectonics, fault types, seismic waves and a tsunami',
    kicker: 'Science', heading: 'How earthquakes work', sub: 'Eight illustrated guides, from plate tectonics to the Ring of Fire.',
  },
  data: {
    title: 'Worldwide Earthquake Data: Live Charts | sisma',
    description: 'Live charts from the USGS catalog: earthquakes per hour and day, magnitudes, depths, activity by region, estimated energy and M7+ earthquakes per year since 1900.',
    path: '/app/science/data', image: 'science', alt: 'Diagrams of plate tectonics, fault types, seismic waves and a tsunami',
    kicker: 'Science · Data', heading: 'Earthquake data', sub: 'Live charts of worldwide seismic activity.',
  },
  ribbon: {
    title: 'Pacific Fire Ribbon: the Ring of Fire as a Live Depth Profile | sisma',
    description: 'The Pacific Ring of Fire unrolled into one long strip from the Andes to New Zealand, with USGS earthquakes placed by distance along the volcanic arcs and by depth.',
    path: '/app/science/ribbon', image: 'science', alt: 'Diagrams of plate tectonics, fault types, seismic waves and a tsunami',
    kicker: 'Science · Pacific Fire Ribbon', heading: 'Pacific Fire Ribbon', sub: 'The Ring of Fire as one long depth profile.',
  },
  library: {
    title: 'In Depth: Earthquakes, Geology and Plate Tectonics | sisma',
    description: 'Long-form, sourced articles on earthquake prediction, plate tectonics and subduction, faults, Earth’s interior, seismic waves, aftershocks and hazards.',
    path: LIBRARY_PATH, image: 'library', alt: 'Diagrams of plate tectonics, fault types, seismic waves and aftershock decay',
    kicker: 'Science · In Depth', heading: 'Earthquakes, in depth', sub: 'Long-form, sourced articles on geology and tectonics.',
  },
  help: {
    title: 'Help & Support — sisma',
    description: 'How to use sisma: the earthquake feed, map and globe, felt reports, sharing, your account and password reset, sisma+ billing, alerts, and troubleshooting.',
    path: '/help', image: 'home', alt: 'sisma: live earthquakes worldwide',
    kicker: '', heading: '', sub: '',
  },
  privacy: {
    title: 'Privacy policy — sisma',
    description: 'What personal data sisma handles, why, which providers process it, and how to delete your account.',
    path: '/privacy', image: 'home', alt: 'sisma: live earthquakes worldwide',
    kicker: '', heading: '', sub: '',
  },
  sources: {
    title: 'Data sources — sisma',
    description: 'Where sisma’s earthquakes, felt reports, tsunami messages, sounds, maps and place names come from, with credits and licences.',
    path: '/sources', image: 'home', alt: 'sisma: live earthquakes worldwide',
    kicker: '', heading: '', sub: '',
  },
  terms: {
    title: 'Terms of service — sisma',
    description: 'The terms for using sisma.io, the sisma app and sisma+ subscriptions.',
    path: '/terms', image: 'home', alt: 'sisma: live earthquakes worldwide',
    kicker: '', heading: '', sub: '',
  },
} satisfies Record<string, Card>;

/** One card per science article, from the article text (content/science.json) and its English title. */
export function articleCard(id: string): Card | null {
  const i = science.findIndex(a => a.id === id);
  if (i < 0) return null;
  const a = science[i], name = en.sci_t[i];
  return {
    title: `${name} — How Earthquakes Work | sisma`,
    description: clip(a.intro, 160),
    path: `/app/science/${a.id}`, image: `science-${a.id}`, alt: `${name}: illustration from the sisma science guide`,
    kicker: `Science · ${String(i + 1).padStart(2, '0')}`, heading: name, sub: clip(firstSentence(a.intro), 130),
  };
}

export const ARTICLE_IDS = science.map(a => a.id);

/** One card per In Depth article (content/library.json): its own SEO title and description, picture library-<id>. */
export function libraryCard(id: string): Card | null {
  const a = libraryArticle(id);
  if (!a) return null;
  return {
    title: `${a.title} | sisma`, description: a.description,
    path: libraryHref(a.id), image: `library-${a.id}`, alt: `${a.title}: an In Depth article from sisma`,
    kicker: 'In Depth', heading: a.title, sub: clip(a.dek, 130),
  };
}
export const LIBRARY_IDS = LIBRARY.map(a => a.id);

/** Next.js metadata for a card: title, description, canonical, Open Graph and the X large-image card. */
export function cardMetadata(c: Card): Metadata {
  const images = [{ url: `/og/${c.image}.jpg`, width: 1200, height: 630, alt: c.alt, type: 'image/jpeg' }];
  const lib = c.path.startsWith(LIBRARY_PATH + '/') ? libraryArticle(c.path.slice(LIBRARY_PATH.length + 1)) : null;
  const article = c.path.startsWith('/app/science/') && c.path !== LIBRARY_PATH;
  return {
    title: c.title,
    description: c.description,
    alternates: { canonical: c.path },
    openGraph: article
      ? { type: 'article', siteName: 'sisma', locale: 'en_US', url: c.path, title: c.title, description: c.description, images,
        ...(lib ? { publishedTime: lib.published, modifiedTime: lib.updated, section: 'Science' } : {}) }
      : { type: 'website', siteName: 'sisma', locale: 'en_US', url: c.path, title: c.title, description: c.description, images },
    twitter: { card: 'summary_large_image', title: c.title, description: c.description, images },
  };
}

/**
 * Site ownership tags for search engines' webmaster tools, from the server env (set in Vercel, then redeploy):
 * GOOGLE_SITE_VERIFICATION (Search Console, URL-prefix property; the sisma.io domain property is verified by DNS),
 * BING_SITE_VERIFICATION (Bing Webmaster Tools, msvalidate.01) and YANDEX_VERIFICATION (Yandex Webmaster).
 * The values are the content of each tool's meta tag and are not secret. docs/search-setup.md
 */
export function siteVerification(env: Record<string, string | undefined> = process.env): Metadata['verification'] {
  const v = (k: string) => env[k]?.trim() || undefined;
  const bing = v('BING_SITE_VERIFICATION');
  const out: NonNullable<Metadata['verification']> = {
    ...(v('GOOGLE_SITE_VERIFICATION') ? { google: v('GOOGLE_SITE_VERIFICATION') } : {}),
    ...(v('YANDEX_VERIFICATION') ? { yandex: v('YANDEX_VERIFICATION') } : {}),
    ...(bing ? { other: { 'msvalidate.01': bing } } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}
