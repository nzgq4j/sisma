'use client';
// Science list. Spec: design/SismaApp.dc.html (isSciList block). Below the illustrated topics, Data (live worldwide
// charts, sisma+: app/science/data), the Pacific Fire Ribbon (live depth profile of the Ring of Fire, sisma+:
// app/science/ribbon) and the In Depth library of long-form articles (lib/library.ts).
import Link from 'next/link';
import science from '@/content/science.json';
import { localArticle } from '@/lib/science';
import { useT } from '@/i18n/I18nProvider';
import { LibraryCards } from '@/components/science/Library';
import { LIBRARY_PATH } from '@/lib/library';
import styles from '@/components/science/science.module.css';

export default function SciencePage() {
  const { m, t, locale } = useT();
  return (
    <div className={styles.list}>
      <p className={styles.lead}>{m.sci_sub}</p>
      <div className={styles.topics}>
        {science.map((a, i) => (
          <Link key={a.id} href={'/app/science/' + a.id} className={styles.topic}>
            <span className={`${styles.tile} ${styles[a.tone as 'violet' | 'mint' | 'warm']}`}><span className="ms" aria-hidden="true">{a.icon}</span></span>
            <span className={styles.topicText}>
              <span className={styles.meta}>{String(i + 1).padStart(2, '0')} · {t('min_read', { n: a.mins })}</span>
              <span className={styles.topicTitle}>{m.sci_t[i]}</span>
              <span className={styles.blurb} lang={localArticle(a, locale).lang}>{localArticle(a, locale).intro}</span>
            </span>
          </Link>
        ))}
      </div>
      <div className={styles.libraryHead}>
        <h2>{m.data.title}</h2>
      </div>
      <Link href="/app/science/data" className={styles.topic}>
        <span className={`${styles.tile} ${styles.violet}`}><span className="ms" aria-hidden="true">monitoring</span></span>
        <span className={styles.topicText}>
          <span className={styles.meta}>{m.data.plus}</span>
          <span className={styles.topicTitle}>{m.data.h1}</span>
          <span className={styles.blurb}>{m.data.card_sub}</span>
        </span>
      </Link>
      <Link href="/app/science/ribbon" className={styles.topic}>
        <span className={`${styles.tile} ${styles.warm}`}><span className="ms" aria-hidden="true">landscape</span></span>
        <span className={styles.topicText}>
          <span className={styles.meta}>{m.ribbon.plus}</span>
          <span className={styles.topicTitle}>{m.ribbon.title}</span>
          {/* card_sub is the share card's template: filled with the Ribbon's defaults (FireRibbon: 30 days, M2.5+). */}
          <span className={styles.blurb}>{m.ribbon.card_sub.replace('{period}', m.ribbon.period_month)
            .replace('{min}', `M${new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(2.5)}+`)}</span>
        </span>
      </Link>
      <div className={styles.libraryHead}>
        <h2>{m.library.title}</h2>
        <Link href={LIBRARY_PATH}>{m.library.all}</Link>
      </div>
      <p className={styles.lead}>{m.library.sub}</p>
      <LibraryCards />
    </div>
  );
}
