'use client';
// Me → Administration → Content calendar: the Bluesky strategy and the planned posts, for administrators only.
// The content comes from /api/admin/social-plan (which re-checks the administrator), never from the page bundle, and
// every page under /app/me is kept out of search (noindex in app/app/me/layout.tsx and the X-Robots-Tag header).
// English, the team's working language, like the admin guide.
import Link from 'next/link';
import { useT } from '@/i18n/I18nProvider';
import { useIsAdmin } from '@/components/admin/LibraryBluesky';
import { SocialCalendar } from '@/components/admin/SocialCalendar';
import me from '../../me.module.css';
import sub from '../../subscription/subscription.module.css';
import cal from '@/components/admin/calendar.module.css';

export default function ContentCalendarPage() {
  const { m } = useT();
  const admin = useIsAdmin();
  const back = <Link href="/app/me/admin" className={sub.back}><span className="ms" aria-hidden="true">arrow_back</span>{m.admin.title}</Link>;
  if (!admin) return <div className={me.page}>{back}<h1 className={sub.h1}>{m.admin.calendar_link}</h1><p className={me.hint}>{m.admin.forbidden}</p></div>;
  return (
    <div className={`${me.page} ${cal.page}`}>
      {back}
      <h1 className={sub.h1} lang="en">Content calendar</h1>
      <div lang="en" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}><SocialCalendar /></div>
    </div>
  );
}
