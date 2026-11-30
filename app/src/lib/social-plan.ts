// Bluesky content calendar (Me → Administration → Content calendar). Planned posts in 10 languages, written ahead,
// each with its local time and region; an administrator reviews them (draft → approved, or skipped). When publishing is
// switched on, the every-minute alert job posts each approved post at its time, one per run. The content lives in the
// database only (social_plan_posts, social_plan_doc; migration 20261129233848_social_plan.sql), never in this repository.
//
// Rules that keep the account from looking automated or tone-deaf:
// - an approved post goes out only within its window after its time (remembrance posts: 3 hours, as they belong to a
//   date; others: 24 hours); after that it is marked missed and can be re-timed by hand;
// - none within 10 minutes of another post by the account (earthquake, In Depth or Play Store posts), so posts never
//   arrive in bursts;
// - none for 12 hours after the account posted an M7.5+ earthquake or a tsunami warning, threat or watch (not
//   advisories, information statements, forecasts or cancellations), so planned posts never appear in the middle of
//   a disaster, while the many M7s far out at sea do not stop the calendar; posts held past their window become missed.
import type { SupabaseClient } from '@supabase/supabase-js';
import { blueskySource, BLUESKY_MAX_GRAPHEMES, detectFacets, graphemes, LIBRARY_CARD_H, LIBRARY_CARD_W, publishPost, siteImage } from './bluesky';
import { SITE } from './site';

export const PLAN_LANGS = ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'zh', 'id', 'tr'] as const;
export const PILLARS = ['remember', 'prepare', 'wonder', 'community', 'data', 'app'] as const;
export const STATUSES = ['draft', 'approved', 'posting', 'posted', 'skipped', 'failed', 'missed'] as const;
export type PlanStatus = (typeof STATUSES)[number];

export interface PlanPost {
  id: string; at: string; tz: string; region: string; lang: string; pillar: string; brief: string | null; facts: string | null;
  text: string; link: string | null; image: string | null; alt: string | null; status: PlanStatus; notes: string | null;
  error: string | null; post_url: string | null; post_uri: string | null; posted_at: string | null; manual: boolean | null;
  likes: number | null; reposts: number | null; replies: number | null; quotes: number | null; stats_at: string | null; updated_at: string;
}

const HOUR = 3_600_000, MINUTE = 60_000;
/** How long after its time a post may still go out. */
export const windowMs = (pillar: string) => (pillar === 'remember' ? 3 : 24) * HOUR;
/** Quiet time around other posts by the account. */
export const GAP_MS = 10 * MINUTE;
/** Hold after an M7.5+ earthquake or a tsunami warning post (in 2025 USGS listed 7 earthquakes of M7.5+, so about
 *  3–4 days a year on hold, against 16 days with M7.0+ and 24 hours). */
export const HOLD_MS = 12 * HOUR;
export const HOLD_MAG = 7.5;

/** Status changes an administrator may make. Posted, posting: final or in progress. */
export function canSetStatus(from: PlanStatus, to: PlanStatus): boolean {
  if (from === 'posted' || from === 'posting') return false;
  return to === 'draft' || to === 'approved' || to === 'skipped';
}

/** Why the text cannot be posted, or null. */
export function textProblem(text: string): 'empty' | 'too_long' | null {
  if (!text.trim()) return 'empty';
  return graphemes(text) > BLUESKY_MAX_GRAPHEMES ? 'too_long' : null;
}

/** The posts due now: approved, time reached, still within their window; oldest first. Pure, for tests. */
export function duePosts<T extends Pick<PlanPost, 'status' | 'at' | 'pillar'>>(posts: T[], now: number): T[] {
  return posts.filter(p => p.status === 'approved' && Date.parse(p.at) <= now && now - Date.parse(p.at) <= windowMs(p.pillar))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
/** Approved posts whose window has passed. */
export function expiredPosts<T extends Pick<PlanPost, 'status' | 'at' | 'pillar'>>(posts: T[], now: number): T[] {
  return posts.filter(p => p.status === 'approved' && now - Date.parse(p.at) > windowMs(p.pillar));
}

/** When the account last posted anything (earthquakes, tsunami messages, In Depth, Play Store, the calendar). */
async function lastAccountPost(db: SupabaseClient): Promise<number> {
  const q = (t: string, col = 'created_at') => db.from(t).select(col).order(col, { ascending: false }).limit(1);
  const rs = await Promise.all([q('bluesky_posts'), q('library_posts'), q('promo_posts'), db.from('social_plan_posts').select('posted_at').not('posted_at', 'is', null).order('posted_at', { ascending: false }).limit(1)]);
  return Math.max(0, ...rs.flatMap(r => ((r.data ?? []) as Record<string, string>[]).map(row => Date.parse(row.created_at ?? row.posted_at))));
}

/** Tsunami levels that hold planned posts: warnings, threats and watches. Advisories, information statements, JMA
 *  forecasts ("slight sea-level change") and "no tsunami risk" do not, nor do cancellations. */
export const HOLD_TSUNAMI_LEVELS = ['major_warning', 'warning', 'threat', 'watch'];

/** Whether one posted bulletin holds planned posts: an M7.5+ earthquake, or a tsunami warning in effect (key from
 *  tsunamiKey in lib/bluesky.ts: incident|level|a for an alert, …|c for its cancellation). */
export function holds(row: { mag: number | string | null; tsunami_key: string | null }): boolean {
  if (row.tsunami_key) {
    const [, level, state] = row.tsunami_key.split('|');
    return state === 'a' && HOLD_TSUNAMI_LEVELS.includes(level);
  }
  return row.mag != null && Number(row.mag) >= HOLD_MAG;
}

/** True while planned posts are on hold: in the last 12 hours the account posted an M7.5+ earthquake or a tsunami warning. */
export async function onHold(db: SupabaseClient, now: number): Promise<boolean> {
  const since = new Date(now - HOLD_MS).toISOString();
  const { data } = await db.from('bluesky_posts').select('mag, tsunami_key').eq('status', 'posted').gte('created_at', since).or(`mag.gte.${HOLD_MAG},tsunami_key.not.is.null`).limit(50);
  return ((data ?? []) as { mag: number | null; tsunami_key: string | null }[]).some(holds);
}

export type PlanOutcome = { ok: true; url: string; image: boolean } | { ok: false; error: string };

/** Claims and publishes one planned post (text, facets, language and, for article posts, the share card). */
export async function publishPlanPost(db: SupabaseClient, p: PlanPost, opts: { manual: boolean; by?: string | null; origin?: string }): Promise<PlanOutcome> {
  const problem = textProblem(p.text);
  if (problem) return { ok: false, error: problem };
  const claim = await db.from('social_plan_posts').update({ status: 'posting', error: null }).eq('id', p.id).eq('status', p.status).select('id');
  if (claim.error || !claim.data?.length) return { ok: false, error: 'taken' };
  try {
    const image = p.image ? ((opts.origin ? await siteImage(p.image, opts.origin, LIBRARY_CARD_W, LIBRARY_CARD_H) : null) ?? await siteImage(p.image, SITE.url, LIBRARY_CARD_W, LIBRARY_CARD_H)) : null;
    const res = await publishPost(db, { text: p.text, facets: detectFacets(p.text), alt: p.alt ?? '', langs: [p.lang] }, image);
    await db.from('social_plan_posts').update({ status: 'posted', post_uri: res.uri, post_url: res.url, posted_at: new Date().toISOString(), manual: opts.manual, updated_by: opts.by ?? null }).eq('id', p.id);
    return { ok: true, url: res.url, image: res.image };
  } catch (e) {
    const error = String((e as Error)?.message ?? e).slice(0, 500);
    await db.from('social_plan_posts').update({ status: 'failed', error }).eq('id', p.id);
    return { ok: false, error };
  }
}

/** The calendar step of the every-minute alert job: at most one post per run. Never throws. */
export async function autoPlanPost(db: SupabaseClient, now: number): Promise<{ posted: boolean; error?: string } | { skipped: string }> {
  try {
    const { data: s } = await db.from('social_plan_settings').select('enabled').eq('id', 1).maybeSingle();
    if (!s?.enabled) return { skipped: 'off' };
    const { data } = await db.from('social_plan_posts').select('*').eq('status', 'approved').lte('at', new Date(now).toISOString()).order('at').limit(50);
    const rows = (data ?? []) as PlanPost[];
    const old = expiredPosts(rows, now);
    if (old.length) await db.from('social_plan_posts').update({ status: 'missed', error: 'window passed' }).in('id', old.map(p => p.id)).eq('status', 'approved');
    const due = duePosts(rows, now);
    if (!due.length) return { skipped: 'none_due' };
    if (await onHold(db, now)) return { skipped: 'hold' };
    if (now - (await lastAccountPost(db)) < GAP_MS) return { skipped: 'gap' };
    if (!(await blueskySource(db))) return { skipped: 'not_configured' };
    const r = await publishPlanPost(db, due[0], { manual: false });
    return r.ok ? { posted: true } : { posted: false, error: r.error };
  } catch (e) {
    console.error('plan auto post', e);
    return { skipped: 'error' };
  }
}

/** Likes, reposts, replies and quotes for posted items, from the public Bluesky app view (25 per request). */
export async function refreshStats(db: SupabaseClient, posts: Pick<PlanPost, 'id' | 'post_uri'>[]): Promise<number> {
  const withUri = posts.filter(p => p.post_uri);
  let n = 0;
  for (let i = 0; i < withUri.length; i += 25) {
    const chunk = withUri.slice(i, i + 25), qs = chunk.map(p => `uris=${encodeURIComponent(p.post_uri!)}`).join('&');
    const r = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${qs}`).catch(() => null);
    if (!r?.ok) continue;
    const { posts: got } = (await r.json()) as { posts: { uri: string; likeCount?: number; repostCount?: number; replyCount?: number; quoteCount?: number }[] };
    const at = new Date().toISOString();
    for (const g of got) {
      const p = chunk.find(c => c.post_uri === g.uri);
      if (!p) continue;
      await db.from('social_plan_posts').update({ likes: g.likeCount ?? 0, reposts: g.repostCount ?? 0, replies: g.replyCount ?? 0, quotes: g.quoteCount ?? 0, stats_at: at }).eq('id', p.id);
      n++;
    }
  }
  return n;
}
