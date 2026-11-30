-- Sign in with Apple refresh tokens (app/src/lib/apple-signin.ts), kept only to revoke the app's access to the person's
-- Apple Account when they delete their sisma account. Server-only: RLS on with no policies, no grants to API roles.
create table public.apple_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.apple_tokens enable row level security;
revoke all on public.apple_tokens from anon, authenticated;
