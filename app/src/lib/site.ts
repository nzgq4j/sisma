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
  // Shown in the privacy policy and terms (operator identity, postal address, contacts).
  legal: {
    operator: 'Crucible Insight LLC',
    entity: 'an Arizona limited liability company',
    address: '15990 S. Rancho Sahuarita Blvd, Sahuarita, AZ 85629, USA',
    privacyEmail: 'privacy@sisma.io',
    policyUpdated: '2026-11-30',
    supportEmail: 'support@sisma.io',
    termsUpdated: '2026-11-30',
    sourcesUpdated: '2026-12-08',
  },
};
