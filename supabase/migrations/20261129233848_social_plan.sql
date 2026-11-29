-- Bluesky content calendar (lib/social-plan.ts; Me → Administration → Content calendar): planned posts in 10 languages
-- with their review status, the publishing switch, and the strategy document. Additive only. The content itself is
-- loaded into these tables, not kept in the (public) repository. Read and written by the server (service role) for
-- administrators; no access for the API roles (RLS on, no policies).

-- One row: publish approved posts automatically at their time (off until an administrator turns it on).
create table public.social_plan_settings (
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles on delete set null
);
insert into public.social_plan_settings (id) values (1);
alter table public.social_plan_settings enable row level security;

-- One row: the strategy, as sections of paragraphs, lists and tables (rendered on the calendar page).
create table public.social_plan_doc (
  id smallint primary key default 1 check (id = 1),
  body jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.social_plan_doc enable row level security;

-- Every planned post. status: draft (written, not reviewed) → approved (will be published at `at` when publishing
-- is on) → posting → posted; or skipped (by an administrator), failed (Bluesky error) or missed (its time passed
-- while not approved, publishing was off, or posts were on hold after a major earthquake).
create table public.social_plan_posts (
  id text primary key,
  at timestamptz not null,
  tz text not null,
  region text not null,
  lang text not null check (lang in ('en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'zh', 'id', 'tr')),
  pillar text not null check (pillar in ('remember', 'prepare', 'wonder', 'community', 'data', 'app')),
  brief text,
  facts text,
  text text not null,
  link text,
  image text,
  alt text,
  status text not null default 'draft' check (status in ('draft', 'approved', 'posting', 'posted', 'skipped', 'failed', 'missed')),
  notes text,
  error text,
  post_uri text,
  post_url text,
  posted_at timestamptz,
  manual boolean,
  likes integer,
  reposts integer,
  replies integer,
  quotes integer,
  stats_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles on delete set null
);
create index social_plan_posts_due on public.social_plan_posts (status, at);
alter table public.social_plan_posts enable row level security;

revoke all on public.social_plan_settings, public.social_plan_doc, public.social_plan_posts from anon, authenticated;
