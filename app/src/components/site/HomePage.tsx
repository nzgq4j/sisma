'use client';
// Public overview website. Spec: design/Sisma Website.dc.html
// (header, hero with live app, features, science, pricing (one yearly plan), languages, footer).
// Added since: the Google Play badge and Product Hunt badge in the hero, the Product Hunt launch section after the
// features (components/site/ProductHunt.tsx), In Depth, and the Google Play trademark line in the footer.
import Link from 'next/link';
import { useT, LOCALES, type Locale } from '@/i18n/I18nProvider';
import { AppPreview } from '@/components/site/AppPreview';
import { LogoMark } from '@/components/Logo';
import { LanguagePicker } from '@/components/LanguagePicker';
import styles from '@/components/site/site.module.css';
import science from '@/content/science.json';
import { MAG_SCALE } from '@/lib/theme';
import { PRICES, TRIAL_DAYS } from '@/lib/entitlements';
import { SITE } from '@/lib/site';
import { SocialLinks } from '@/components/site/Social';
import { PhBadge, PhLaunch } from '@/components/site/ProductHunt';
import type { InDepthTeasers } from '@/lib/library-teasers';

const LOCALE_FLAGS = LOCALES as { code: Locale; name: string; flag?: string }[];
const TONE: Record<string, string> = { violet: styles.toneViolet, mint: styles.toneMint, warm: styles.toneWarm };
// Low → high, the order the hero scale reads in.
const MAG_STEPS = [...MAG_SCALE].reverse().map(([, fill]) => fill);

const usd = (n: number) => '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** inDepth: the newest In Depth articles in every language, chosen on the server (lib/library-teasers.ts). */
export function Home({ inDepth }: { inDepth: InDepthTeasers }) {
  const { m, t, locale, setLocale } = useT();
  const w = m.web;
  const teasers = inDepth.items[locale] ?? inDepth.items.en ?? [];
  // sisma+ is one yearly plan; the line under the price gives the monthly equivalent.
  const annual = PRICES.yearly.usd;
  const price = usd(annual), per = t('per_year');
  const priceSub = `$${(annual / 12).toFixed(2)} ${t('per_month')}`;

  return (
    <div className={styles.site}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a href="#top" className={styles.brand}>
            <LogoMark size={34} fixed />
            <span className={styles.wordmark}>sisma<span>.io</span></span>
          </a>
          <nav className={styles.nav}>
            <a href="#features">{w.nav_features}</a>
            <a href="#science">{w.nav_science}</a>
            {/* Hidden on phones (the section follows Science), so the menu stays on one line there. */}
            <a href="#in-depth" className={styles.navWide}>{m.library.title}</a>
            <a href="#pricing">{w.nav_pricing}</a>
          </nav>
          <div className={styles.headerActions}>
            <LanguagePicker sheetClassName={styles.lightVars}>{(open, cur) => (
              <button type="button" className={styles.langSelect} onClick={open} aria-haspopup="dialog" aria-label={`${t('language')}: ${cur.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- tiny bundled SVGs */}
                {cur.flag && <img src={`/flags/${cur.flag}.svg`} alt="" width={20} height={20} className={styles.flagSm} />}
                {cur.name}<span className={styles.ms} aria-hidden="true">expand_more</span>
              </button>
            )}</LanguagePicker>
            <Link href={SITE.appPath} className={styles.pillSmall}>{w.open_app}</Link>
          </div>
        </div>
      </header>

      <main>
        <section id="top" className={styles.hero}>
          <div className={styles.heroText}>
            <div className={styles.tag}><span className={styles.tagDot} />{t('app_tag')}</div>
            <h1 className={styles.h1}>{w.hero_h}</h1>
            <p className={styles.lead}>{w.hero_p}</p>
            {/* One row: Open the app, Google Play and Product Hunt, all the same height (they wrap on narrow screens). */}
            <div className={`${styles.ctaRow} ${styles.heroCtas}`}>
              <Link href={SITE.appPath} className={styles.ctaPrimary}><span className={styles.ms} aria-hidden="true">open_in_new</span>{w.open_app}</Link>
              <a href={SITE.playUrl} className={styles.playBadge}>
                {/* Google's official badge in the reader's language (public/badges/google-play/<locale>.png). */}
                {/* eslint-disable-next-line @next/next/no-img-element -- small bundled PNG */}
                <img src={`/badges/google-play/${locale}.png`} alt={w.play} width={141} height={42} />
              </a>
              <PhBadge />
            </div>
            <div className={styles.magScale} aria-hidden="true">
              <span className={styles.magLabel} style={{ marginRight: 6 }}>M</span>
              {MAG_STEPS.map(c => <span key={c} className={styles.magBar} style={{ background: c }} />)}
              <span className={styles.magLabel} style={{ marginLeft: 6 }}>7+</span>
            </div>
          </div>
          <AppPreview />
        </section>

        <section id="features" className={styles.features}>
          {([
            ['sort', styles.toneViolet, w.f1_h, w.f1_p],
            ['public', styles.toneMint, w.f2_h, w.f2_p],
            ['vibration', styles.toneWarm, w.f3_h, w.f3_p],
            ['science', styles.toneViolet, w.f4_h, w.f4_p],
          ] as const).map(([icon, tone, h, p]) => (
            <div key={icon} className={styles.featureCard}>
              <span className={`${styles.featureIcon} ${tone}`}><span className={styles.ms} aria-hidden="true">{icon}</span></span>
              <h3 className={styles.h3}>{h}</h3>
              <p className={styles.body}>{p}</p>
            </div>
          ))}
        </section>

        <PhLaunch />

        <section id="science" className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 className={styles.h2}>{t('sci_title')}</h2>
            <p className={styles.sub}>{t('sci_sub')}</p>
          </div>
          <div className={styles.topicGrid}>
            {science.map((a, i) => (
              <Link key={a.id} href={`${SITE.appPath}/science/${a.id}`} className={styles.topic}>
                <div className={styles.topicTop}>
                  <span className={`${styles.topicIcon} ${TONE[a.tone] ?? styles.toneViolet}`}><span className={styles.ms} aria-hidden="true">{a.icon}</span></span>
                  <span className={styles.topicNum}>{String(i + 1).padStart(2, '0')}</span>
                </div>
                <div className={styles.topicTitle}>{m.sci_t[i]}</div>
                <div className={styles.topicBlurb}>{a.intro}</div>
              </Link>
            ))}
          </div>
        </section>

        <section id="in-depth" className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 className={styles.h2}>{m.library.title}</h2>
            <p className={styles.sub}>{m.library.sub}</p>
          </div>
          <div className={styles.topicGrid}>
            {teasers.map(a => {
              return (
                <Link key={a.id} href={a.href} className={styles.topic} lang={a.lang}>
                  <div className={styles.topicTop}>
                    <span className={`${styles.topicIcon} ${TONE[a.tone] ?? styles.toneViolet}`}><span className={styles.ms} aria-hidden="true">{a.icon}</span></span>
                    <span className={styles.topicNum}>{t('min_read', { n: a.mins })}</span>
                  </div>
                  <div className={styles.topicTitle}>{a.title}</div>
                  <div className={styles.topicBlurb}>{a.dek}</div>
                </Link>
              );
            })}
          </div>
          <div className={styles.ctaRow}>
            <Link href={inDepth.href} className={styles.ctaSecondary}>
              <span className={styles.ms} aria-hidden="true">menu_book</span>{m.library.all} · {m.library.count.replace('{n}', String(inDepth.count))}
            </Link>
          </div>
        </section>

        <section id="pricing" className={styles.section}>
          <div className={styles.priceHead}>
            <div className={styles.sectionHead}>
              <h2 className={styles.h2}>{w.price_h}</h2>
              <p className={styles.sub}>{w.price_p.replace('{n}', String(TRIAL_DAYS))}</p>
            </div>
          </div>
          <div className={styles.planGrid}>
            <div className={`${styles.plan} ${styles.planFree}`}>
              <div className={styles.planHead}>
                <span className={styles.planName}>{t('plan_free')}</span>
                <span className={styles.price}>$0</span>
              </div>
              <div className={styles.entList}>
                {m.ent_free.map(e => <div key={e} className={styles.ent}><span className={styles.ms} aria-hidden="true">check</span>{e}</div>)}
              </div>
              <Link href={SITE.appPath} className={styles.planCtaFree}>{w.open_app}</Link>
            </div>
            <div className={`${styles.plan} ${styles.planPlus}`}>
              <div className={styles.planHead}>
                <div className={styles.planNameRow}>
                  <span className={styles.planNamePlus}>sisma+</span>
                </div>
                <div className={styles.priceRow}><span className={styles.price}>{price}</span><span className={styles.per}>{per}</span></div>
                <span className={styles.priceSub}>{priceSub}</span>
              </div>
              <div className={styles.plusLead}>{t('everything_free')}</div>
              <div className={styles.entList}>
                {m.ent_plus.map(e => <div key={e} className={`${styles.ent} ${styles.entPlus}`}><span className={styles.ms} aria-hidden="true">check_circle</span>{e}</div>)}
              </div>
              <Link href={`${SITE.appPath}/me`} className={styles.planCtaPlus}>{t('trial', { n: TRIAL_DAYS })}</Link>
            </div>
          </div>
        </section>

        <section className={styles.langs}>
          <h2 className={styles.langH}>{w.lang_h}</h2>
          <div className={styles.chips}>
            {LOCALE_FLAGS.map(l => (
              <button key={l.code} type="button" lang={l.code} className={styles.chip} aria-pressed={l.code === locale} onClick={() => setLocale(l.code)}>
                {l.flag && (
                  // eslint-disable-next-line @next/next/no-img-element -- tiny bundled SVGs, no optimisation needed
                  <img src={`/flags/${l.flag}.svg`} alt="" width={26} height={26} className={styles.flag} />
                )}
                {l.name}
              </button>
            ))}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.footerInner} ${styles.footerStack}`}>
          <div className={styles.footerRow}>
            <a href="#top" className={styles.footerBrand}>
              <LogoMark size={36} fixed />
              <span className={styles.footerMark}>sisma<span>.io</span></span>
            </a>
            <SocialLinks label={w.follow} />
          </div>
          <div className={styles.footerRow}>
            <p className={styles.footerText}>{w.warning}</p>
            <span className={styles.footerLinks}>
              <Link href="/sources" className={styles.footerLink}>{m.data_sources}</Link>
              <Link href="/privacy" className={styles.footerLink}>{w.privacy}</Link>
              <Link href="/terms" className={styles.footerLink}>{w.terms}</Link>
              <Link href="/help" className={styles.footerLink}>{w.help}</Link>
            </span>
          </div>
          <p className={styles.footerNote}>{w.play_tm}</p>
        </div>
      </footer>
    </div>
  );
}
