export const SITE = {
  name: 'sisma',
  domain: 'sisma.io',
  url: process.env.NEXT_PUBLIC_SITE_URL ?? 'https://sisma.io',
  appPath: '/app',
  // Google Play listing. Until the app is published the site's Play button points at the pricing section.
  playUrl: process.env.NEXT_PUBLIC_PLAY_URL || '#pricing',
  // Newsletter and social accounts: the front page footer (components/site/Social.tsx) and the Organization's sameAs.
  social: {
    substack: 'https://substack.com/@sismaapp',
    instagram: 'https://www.instagram.com/sisma_io/',
    threads: 'https://www.threads.com/@sisma_io',
    bluesky: 'https://bsky.app/profile/sisma.io',
  },
  // Product Hunt launch (10 Dec 2026, 00:01 Pacific): the front page badge and launch section
  // (components/site/ProductHunt.tsx). The badge image is Product Hunt's own and changes after the launch.
  productHunt: {
    badgeHref: 'https://www.producthunt.com/products/sisma?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-sisma',
    badgeSrc: 'https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1349644&theme=light&t=1796728388558',
    cardHref: 'https://www.producthunt.com/products/sisma?embed=true&utm_source=embed&utm_medium=post_embed',
    launchAt: '2026-12-10T00:01:00-08:00',
  },
  // Shown in the privacy policy and terms (operator identity, postal address, contacts).
  legal: {
    operator: 'Crucible Insight LLC',
    entity: 'an Arizona limited liability company',
    address: '15990 S. Rancho Sahuarita Blvd, Sahuarita, AZ 85629, USA',
    privacyEmail: 'privacy@sisma.io',
    policyUpdated: '2026-12-08',
    supportEmail: 'support@sisma.io',
    termsUpdated: '2026-11-30',
    sourcesUpdated: '2026-12-08',
  },
};
