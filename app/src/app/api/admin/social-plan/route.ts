// Bluesky content calendar (lib/social-plan.ts). Administrators only; the content is served from the database only.
// GET   /api/admin/social-plan              — publishing switch, hold state, strategy document and every planned post
// GET   /api/admin/social-plan?stats=1      — the same after refreshing likes, reposts, replies and quotes of posted items
// PATCH /api/admin/social-plan { enabled }  — publish approved posts automatically on/off
// PATCH /api/admin/social-plan { ids, status } — approve, return to draft or skip one or more posts
// PATCH /api/admin/social-plan { id, text?, at?, notes? } — edit one post (text within 300 characters; a new time
//        returns a missed or failed post to draft)
// POST  /api/admin/social-plan { id }       — post now
import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/admin';
import { blueskySource } from '@/lib/bluesky';
import { canSetStatus, onHold, publishPlanPost, refreshStats, STATUSES, textProblem, type PlanPost, type PlanStatus } from '@/lib/social-plan';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const isStatus = (v: unknown): v is PlanStatus => typeof v === 'string' && (STATUSES as readonly string[]).includes(v);

export async function GET(req: NextRequest) {
  const a = await requireAdmin(req);
  if (!a) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (req.nextUrl.searchParams.get('stats') === '1') {
    const { data } = await a.db.from('social_plan_posts').select('id, post_uri').eq('status', 'posted');
    await refreshStats(a.db, (data ?? []) as Pick<PlanPost, 'id' | 'post_uri'>[]);
  }
  const now = Date.now();
  const [settings, doc, posts, source, hold] = await Promise.all([
    a.db.from('social_plan_settings').select('enabled, updated_at').eq('id', 1).maybeSingle(),
    a.db.from('social_plan_doc').select('body, updated_at').eq('id', 1).maybeSingle(),
    a.db.from('social_plan_posts').select('*').order('at'),
    blueskySource(a.db),
    onHold(a.db, now),
  ]);
  if (!settings.data) return NextResponse.json({ error: 'not_set_up' }, { status: 501 });
  return NextResponse.json({
    configured: !!source, enabled: settings.data.enabled, hold,
    doc: doc.data?.body ?? null, docUpdated: doc.data?.updated_at ?? null,
    posts: (posts.data ?? []) as PlanPost[],
  }, { headers: { 'cache-control': 'no-store' } });
}

export async function PATCH(req: NextRequest) {
  const a = await requireAdmin(req);
  if (!a) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { enabled?: unknown; ids?: unknown; status?: unknown; id?: unknown; text?: unknown; at?: unknown; notes?: unknown };
  const stamp = { updated_at: new Date().toISOString(), updated_by: a.user.id };

  if (typeof body.enabled === 'boolean') {
    const { error } = await a.db.from('social_plan_settings').update({ enabled: body.enabled, ...stamp }).eq('id', 1);
    return error ? NextResponse.json({ error: 'save_failed' }, { status: 500 }) : NextResponse.json({ enabled: body.enabled });
  }

  if (Array.isArray(body.ids) && isStatus(body.status)) {
    const ids = body.ids.filter((x): x is string => typeof x === 'string').slice(0, 500), to = body.status;
    const { data } = await a.db.from('social_plan_posts').select('id, status, text').in('id', ids);
    const rows = (data ?? []) as Pick<PlanPost, 'id' | 'status' | 'text'>[];
    const ok = rows.filter(r => canSetStatus(r.status, to) && (to !== 'approved' || !textProblem(r.text))).map(r => r.id);
    if (ok.length) {
      const { error } = await a.db.from('social_plan_posts').update({ status: to, error: null, ...stamp }).in('id', ok);
      if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 });
    }
    return NextResponse.json({ changed: ok.length, unchanged: rows.length - ok.length });
  }

  if (typeof body.id === 'string') {
    const { data } = await a.db.from('social_plan_posts').select('id, status').eq('id', body.id).maybeSingle();
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const row = data as Pick<PlanPost, 'id' | 'status'>;
    if (row.status === 'posted' || row.status === 'posting') return NextResponse.json({ error: 'already_posted' }, { status: 409 });
    const patch: Record<string, unknown> = { ...stamp };
    if (body.text !== undefined) {
      if (typeof body.text !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 });
      const p = textProblem(body.text);
      if (p) return NextResponse.json({ error: p }, { status: 400 });
      patch.text = body.text;
    }
    if (body.at !== undefined) {
      const t = typeof body.at === 'string' ? Date.parse(body.at) : NaN;
      if (!Number.isFinite(t)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
      patch.at = new Date(t).toISOString();
      if (row.status === 'missed' || row.status === 'failed') { patch.status = 'draft'; patch.error = null; }
    }
    if (body.notes !== undefined) patch.notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.slice(0, 2000) : null;
    const { data: saved, error } = await a.db.from('social_plan_posts').update(patch).eq('id', row.id).select('*').single();
    return error ? NextResponse.json({ error: 'save_failed' }, { status: 500 }) : NextResponse.json({ post: saved });
  }
  return NextResponse.json({ error: 'bad_request' }, { status: 400 });
}

export async function POST(req: NextRequest) {
  const a = await requireAdmin(req);
  if (!a) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (!(await blueskySource(a.db))) return NextResponse.json({ error: 'not_configured' }, { status: 501 });
  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof id !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const { data } = await a.db.from('social_plan_posts').select('*').eq('id', id).maybeSingle();
  if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const p = data as PlanPost;
  if (p.status === 'posted' || p.status === 'posting') return NextResponse.json({ error: 'already_posted' }, { status: 409 });
  const r = await publishPlanPost(a.db, p, { manual: true, by: a.user.id, origin: req.nextUrl.origin });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.error === 'taken' ? 409 : 502 });
  return NextResponse.json({ url: r.url, image: r.image });
}
