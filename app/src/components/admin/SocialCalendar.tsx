'use client';
// Me → Administration → Content calendar (lib/social-plan.ts; /api/admin/social-plan re-checks the administrator and
// serves the content from the database). Two views: the calendar (publishing switch, filters, posts by week with their
// local time and region, approve / skip / edit / post now, engagement) and the strategy document. English, like the
// admin guide.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sheet } from '@/components/Sheet';
import { useAdminApi } from '@/components/admin/LibraryBluesky';
import me from '@/app/app/me/me.module.css';
import styles from '@/app/app/me/admin/admin.module.css';
import help from '@/app/help/help.module.css';
import cal from './calendar.module.css';

type Status = 'draft' | 'approved' | 'posting' | 'posted' | 'skipped' | 'failed' | 'missed';
interface Post {
  id: string; at: string; tz: string; region: string; lang: string; pillar: string; brief: string | null; facts: string | null;
  text: string; link: string | null; image: string | null; status: Status; notes: string | null; error: string | null;
  post_url: string | null; manual: boolean | null; likes: number | null; reposts: number | null; replies: number | null; quotes: number | null; stats_at: string | null;
}
type Block = { p: string } | { ul: string[] } | { table: { head: string[]; rows: string[][] } };
interface Doc { title?: string; updated?: string; sections: { id: string; h: string; blocks: Block[] }[] }
interface Data { configured: boolean; enabled: boolean; hold: boolean; doc: Doc | null; posts: Post[] }

const LANGS: Record<string, string> = { en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', it: 'Italiano', pt: 'Português', ja: '日本語', zh: '中文', id: 'Bahasa Indonesia', tr: 'Türkçe' };
const PILLARS: Record<string, string> = { remember: 'Remember', prepare: 'Prepare', wonder: 'Curiosity', community: 'Conversation', data: 'Data', app: 'App' };
const STATUS: Record<Status, string> = { draft: 'Draft', approved: 'Approved', posting: 'Posting', posted: 'Posted', skipped: 'Skipped', failed: 'Failed', missed: 'Missed' };
const ALL = 'all';
const graphemes = (s: string) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;
/** Monday 00:00 (viewer's time) of the week containing `d`. */
const weekStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
/** A Date as the value of a datetime-local input (viewer's time). */
const localInput = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

export function SocialCalendar() {
  const api = useAdminApi();
  const [data, setData] = useState<Data | null | 'error'>(null);
  const [view, setView] = useState<'calendar' | 'strategy'>('calendar');
  const [f, setF] = useState({ month: ALL, lang: ALL, pillar: ALL, status: ALL });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [edit, setEdit] = useState<Post | null>(null);

  const load = useCallback(async (stats = false) => {
    const r = await api(`/api/admin/social-plan${stats ? '?stats=1' : ''}`).catch(() => null);
    setData(r?.ok ? ((await r.json()) as Data) : 'error');
  }, [api]);
  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  const posts = useMemo(() => (data && data !== 'error' ? data.posts : []), [data]);
  const months = useMemo(() => [...new Set(posts.map(p => p.at.slice(0, 7)))], [posts]);
  const shown = posts.filter(p => (f.month === ALL || p.at.startsWith(f.month)) && (f.lang === ALL || p.lang === f.lang)
    && (f.pillar === ALL || p.pillar === f.pillar) && (f.status === ALL || p.status === f.status));
  const weeks = useMemo(() => {
    const m = new Map<number, Post[]>();
    for (const p of shown) { const k = weekStart(new Date(p.at)).getTime(); m.set(k, [...(m.get(k) ?? []), p]); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [shown]);

  const setStatus = async (ids: string[], status: Status) => {
    setBusy(ids.join()); setMsg(null);
    const r = await api('/api/admin/social-plan', { method: 'PATCH', body: JSON.stringify({ ids, status }) }).catch(() => null);
    const j = r?.ok ? ((await r.json()) as { changed: number; unchanged: number }) : null;
    setMsg(j ? `${j.changed} changed${j.unchanged ? `, ${j.unchanged} unchanged` : ''}.` : 'Could not save.');
    setBusy(null); void load();
  };
  const toggle = async () => {
    if (!data || data === 'error') return;
    setData({ ...data, enabled: !data.enabled });
    await api('/api/admin/social-plan', { method: 'PATCH', body: JSON.stringify({ enabled: !data.enabled }) }).catch(() => null);
    void load();
  };
  const postNow = async (p: Post) => {
    if (!confirm(`Post this ${LANGS[p.lang]} post to Bluesky now?`)) return;
    setBusy(p.id); setMsg(null);
    const r = await api('/api/admin/social-plan', { method: 'POST', body: JSON.stringify({ id: p.id }) }).catch(() => null);
    const j = r ? ((await r.json().catch(() => ({}))) as { url?: string; error?: string }) : {};
    setMsg(r?.ok ? 'Posted.' : `Not posted: ${j.error ?? 'network error'}.`);
    setBusy(null); void load();
  };

  if (!data) return <p className={me.hint}>Loading…</p>;
  if (data === 'error') return <p className={me.errLine} role="alert">The content calendar is not set up yet, or could not be loaded.</p>;

  const count = (s: Status) => posts.filter(p => p.status === s).length;
  const linked = posts.filter(p => p.link).length;
  const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const weekFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });
  const localFmt = (p: Post) => new Intl.DateTimeFormat('en-GB', { timeZone: p.tz, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(p.at));
  const select = (key: keyof typeof f, label: string, opts: [string, string][]) => (
    <label className={cal.filter}><span>{label}</span>
      <select value={f[key]} onChange={e => setF({ ...f, [key]: e.target.value })}>
        <option value={ALL}>All</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <div className={cal.tabs} role="tablist">
        {(['calendar', 'strategy'] as const).map(v => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={cal.tab} onClick={() => setView(v)}>{v === 'calendar' ? 'Calendar' : 'Strategy'}</button>
        ))}
      </div>

      {view === 'strategy' ? <Strategy doc={data.doc} /> : (
        <>
          <div className={me.card}>
            <button type="button" className={me.row} role="switch" aria-checked={data.enabled} onClick={() => void toggle()} disabled={!data.configured && !data.enabled}>
              <span className="ms" aria-hidden="true">event_available</span>
              <span className={me.grow}>Publish approved posts automatically
                <span className={me.rowHint}>Approved posts go out at their scheduled time, one at a time, never within 10 minutes of another sisma post. Drafts are never posted.</span>
              </span>
              <span className={me.switch} aria-hidden="true"><span /></span>
            </button>
          </div>
          {!data.configured && <p className={me.errLine} role="alert">No Bluesky account is signed in on the admin page.</p>}
          {data.hold && <p className={cal.hold} role="status"><span className="ms" aria-hidden="true">pause_circle</span>On hold: sisma posted an M7+ earthquake or a tsunami alert (warning, threat, watch or advisory) in the last 24 hours. Planned posts wait until 24 hours have passed.</p>}

          <ul className={cal.stats}>
            <li><strong>{posts.length}</strong> planned</li>
            {(['draft', 'approved', 'posted', 'skipped', 'missed', 'failed'] as Status[]).map(s => count(s) ? <li key={s}><strong>{count(s)}</strong> {STATUS[s].toLowerCase()}</li> : null)}
            <li><strong>{posts.length ? Math.round((linked / posts.length) * 100) : 0}%</strong> with a link</li>
          </ul>

          <div className={cal.filters}>
            {select('month', 'Month', months.map(m => [m, new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(`${m}-15T00:00:00Z`))]))}
            {select('lang', 'Language', Object.entries(LANGS))}
            {select('pillar', 'Pillar', Object.entries(PILLARS))}
            {select('status', 'Status', Object.entries(STATUS))}
          </div>
          <div className={cal.toolbar}>
            <span className={me.hint}>{shown.length} shown · times in your time zone, local time of the audience beside it</span>
            <button type="button" className={styles.secondary} onClick={() => { setBusy('stats'); void load(true).then(() => setBusy(null)); }} disabled={busy === 'stats'}>Refresh engagement</button>
          </div>
          {msg && <p className={me.hint} role="status">{msg}</p>}

          {weeks.map(([k, list]) => {
            const drafts = list.filter(p => p.status === 'draft').map(p => p.id);
            return (
              <section key={k} className={cal.week}>
                <div className={cal.weekHead}>
                  <h2>Week of {weekFmt.format(new Date(k))}</h2>
                  {drafts.length > 0 && <button type="button" className={styles.linkBtn} disabled={busy === drafts.join()} onClick={() => void setStatus(drafts, 'approved')}>Approve {drafts.length} draft{drafts.length > 1 ? 's' : ''}</button>}
                </div>
                <ul className={cal.posts}>
                  {list.map(p => (
                    <li key={p.id} className={cal.post} data-status={p.status}>
                      <div className={cal.meta}>
                        <time dateTime={p.at}>{fmt.format(new Date(p.at))}</time>
                        <span className={cal.local}>{localFmt(p)} · {p.region}</span>
                      </div>
                      <div className={cal.chips}>
                        <span className={cal.chip}>{LANGS[p.lang] ?? p.lang}</span>
                        <span className={cal.chip} data-pillar={p.pillar}>{PILLARS[p.pillar] ?? p.pillar}</span>
                        <span className={cal.status} data-status={p.status}>{STATUS[p.status]}{p.manual ? ' by hand' : ''}</span>
                        {p.link && <span className={cal.chip} title={p.link}><span className="ms" aria-hidden="true">link</span>Link</span>}
                        {p.image && <span className={cal.chip}><span className="ms" aria-hidden="true">image</span>Card</span>}
                      </div>
                      <p className={cal.text} lang={p.lang}>{p.text}</p>
                      {p.notes && <p className={cal.note}><span className="ms" aria-hidden="true">sticky_note_2</span>{p.notes}</p>}
                      {p.error && <p className={styles.err}>{p.error}</p>}
                      {p.status === 'posted' && p.stats_at && (
                        <p className={cal.engage}>♥ {p.likes ?? 0} · Reposts {p.reposts ?? 0} · Replies {p.replies ?? 0} · Quotes {p.quotes ?? 0}</p>
                      )}
                      <div className={cal.actions}>
                        {p.status === 'posted' ? (p.post_url && <a className={styles.linkBtn} href={p.post_url} target="_blank" rel="noopener noreferrer">Open on Bluesky</a>) : p.status !== 'posting' && (
                          <>
                            {p.status !== 'approved' && <button type="button" className={cal.act} disabled={!!busy} onClick={() => void setStatus([p.id], 'approved')}>Approve</button>}
                            {p.status === 'approved' && <button type="button" className={cal.act} disabled={!!busy} onClick={() => void setStatus([p.id], 'draft')}>Back to draft</button>}
                            {p.status !== 'skipped' && <button type="button" className={cal.act} disabled={!!busy} onClick={() => void setStatus([p.id], 'skipped')}>Skip</button>}
                            <button type="button" className={cal.act} disabled={!!busy} onClick={() => setEdit(p)}>Edit</button>
                            <button type="button" className={cal.act} disabled={!!busy || !data.configured} onClick={() => void postNow(p)}>Post now</button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {!weeks.length && <p className={me.hint}>No posts match these filters.</p>}
        </>
      )}
      <EditSheet post={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); }} />
    </>
  );
}

function EditSheet({ post, onClose, onSaved }: { post: Post | null; onClose: () => void; onSaved: () => void }) {
  const api = useAdminApi();
  const [text, setText] = useState(post?.text ?? '');
  const [at, setAt] = useState(post ? localInput(post.at) : '');
  const [notes, setNotes] = useState(post?.notes ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [key, setKey] = useState(post?.id);
  if (post && key !== post.id) { setKey(post.id); setText(post.text); setAt(localInput(post.at)); setNotes(post.notes ?? ''); setErr(null); }
  if (!post) return null;
  const n = graphemes(text), over = n > 300;
  const save = async () => {
    setErr(null);
    const body: Record<string, unknown> = { id: post.id, text, notes };
    if (at && at !== localInput(post.at)) body.at = new Date(at).toISOString();
    const r = await api('/api/admin/social-plan', { method: 'PATCH', body: JSON.stringify(body) }).catch(() => null);
    if (r?.ok) onSaved(); else setErr(`Not saved${r ? `: ${((await r.json().catch(() => ({}))) as { error?: string }).error ?? r.status}` : ''}.`);
  };
  return (
    <Sheet open onClose={onClose} title="Edit post">
      <div className={styles.preview}>
        {post.brief && <p className={me.hint}><strong>Brief:</strong> {post.brief}</p>}
        {post.facts && <p className={me.hint}><strong>Verified facts:</strong> {post.facts}</p>}
        <label className={styles.field}><span>Text</span>
          <textarea className={styles.textarea} lang={post.lang} rows={8} value={text} onChange={e => setText(e.target.value)} />
          <em className={over ? styles.over : undefined}>{n} / 300 characters</em>
        </label>
        <label className={styles.field}><span>Time <em>(your time zone; audience: {post.tz})</em></span>
          <input className={styles.input} type="datetime-local" value={at} onChange={e => setAt(e.target.value)} />
        </label>
        <label className={styles.field}><span>Notes</span>
          <textarea className={styles.textarea} rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        </label>
        {err && <p className={me.errLine} role="alert">{err}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={onClose}>Cancel</button>
          <button type="button" className={styles.secondary} disabled={over || !text.trim()} onClick={() => void save()}>Save</button>
        </div>
      </div>
    </Sheet>
  );
}

function Strategy({ doc }: { doc: Doc | null }) {
  if (!doc?.sections?.length) return <p className={me.hint}>No strategy document yet.</p>;
  return (
    <div className={help.doc} lang="en">
      {doc.updated && <p className={me.hint}>Updated {doc.updated}</p>}
      <p className={cal.toc}>{doc.sections.map((s, i) => <span key={s.id}>{i ? ' · ' : ''}<a href={`#${s.id}`}>{s.h}</a></span>)}</p>
      {doc.sections.map(s => (
        <section key={s.id}>
          <h2 id={s.id}>{s.h}</h2>
          {s.blocks.map((b, i) => 'p' in b ? <p key={i}>{b.p}</p>
            : 'ul' in b ? <ul key={i}>{b.ul.map((x, j) => <li key={j}>{x}</li>)}</ul>
            : (
              <div key={i} className={cal.tableWrap}>
                <table className={cal.table}>
                  <thead><tr>{b.table.head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
                  <tbody>{b.table.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}
