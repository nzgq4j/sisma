-- App Store in-app purchase for the iOS app (app/src/lib/app-store.ts): a third billing source, and the subscription's
-- original transaction id (stable across renewals), unique so one purchase can't unlock two accounts. Server-only:
-- no grant to authenticated (profile columns are granted one by one).
alter table public.profiles drop constraint profiles_billing_source_check;
alter table public.profiles add constraint profiles_billing_source_check check (billing_source in ('stripe', 'play', 'app_store'));
alter table public.profiles add column app_store_original_transaction_id text;
alter table public.profiles add constraint profiles_app_store_original_transaction_id_key unique (app_store_original_transaction_id);
