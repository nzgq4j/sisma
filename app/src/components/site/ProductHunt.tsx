// sisma's Product Hunt launch on the front page (SITE.productHunt): Product Hunt's badge in the hero (PhBadge) and a
// launch section (PhLaunch) whose card follows Product Hunt's embed in the site's own style. Until launch time the
// section gives the launch date in the reader's language; from then on it says sisma is on Product Hunt.
// The badge image is served by Product Hunt (it changes after the launch), so the privacy policy lists Product Hunt.
import { useSyncExternalStore } from 'react';
import { useT } from '@/i18n/I18nProvider';
import { LogoMark } from '@/components/Logo';
import { SITE } from '@/lib/site';
import styles from '@/components/site/site.module.css';

const PH = SITE.productHunt;
const LAUNCH = Date.parse(PH.launchAt);
// Product Hunt's logo, from Simple Icons (CC0, simpleicons.org), in Product Hunt's own colour.
const PH_LOGO = 'M13.604 8.4h-3.405V12h3.405c.995 0 1.801-.806 1.801-1.801 0-.993-.805-1.799-1.801-1.799zM12 0C5.372 0 0 5.372 0 12s5.372 12 12 12 12-5.372 12-12S18.628 0 12 0zm1.604 14.4h-3.405V18H7.801V6h5.804c2.319 0 4.2 1.88 4.2 4.199 0 2.321-1.881 4.201-4.201 4.201z';
const MAX_TIMEOUT = 2 ** 31 - 1;
// Keeps the name on one line (headings and the button would otherwise break it, in Japanese especially).
const nb = (s: string) => s.replace(/Product Hunt/g, 'Product\u00a0Hunt');

/** True from launch time on. The server render says "not yet"; an open page switches when the launch starts. */
function useLaunched() {
  return useSyncExternalStore(
    notify => {
      const left = LAUNCH - Date.now();
      if (left <= 0 || left > MAX_TIMEOUT) return () => {};
      const id = setTimeout(notify, left + 1000);
      return () => clearTimeout(id);
    },
    () => Date.now() >= LAUNCH,
    () => false,
  );
}

export function PhBadge() {
  const { m } = useT();
  return (
    <a href={PH.badgeHref} target="_blank" rel="noopener noreferrer" className={styles.phBadge}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Product Hunt's own badge, served by Product Hunt */}
      <img src={PH.badgeSrc} alt={m.web.ph_badge_alt} width={250} height={54} />
    </a>
  );
}

export function PhLaunch() {
  const { m, locale } = useT();
  const w = m.web;
  const live = useLaunched();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'America/Los_Angeles' }).format(LAUNCH);
  return (
    <section id="launch" className={styles.section}>
      <div className={styles.phLaunch}>
        <div className={styles.sectionHead}>
          <span className={styles.phTag}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d={PH_LOGO} fill="#FF6154" /></svg>
            {w.ph_tag}
          </span>
          <h2 className={styles.h2}>{nb(live ? w.ph_live_h : w.ph_soon_h)}</h2>
          <p className={styles.sub}>{nb(live ? w.ph_live_p : w.ph_soon_p.replace('{date}', date))}</p>
        </div>
        <div className={styles.phCard}>
          <div className={styles.phCardHead}>
            <LogoMark size={64} fixed />
            <div className={styles.phCardText}>
              <h3 className={styles.phName}>sisma</h3>
              <p className={styles.phTagline}>{w.ph_tagline}</p>
            </div>
          </div>
          <a href={PH.cardHref} target="_blank" rel="noopener noreferrer" className={styles.phCta}>
            {nb(w.ph_cta)}<span className={styles.ms} aria-hidden="true">arrow_forward</span>
          </a>
        </div>
      </div>
    </section>
  );
}
